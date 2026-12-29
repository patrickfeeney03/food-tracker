import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ZodError } from 'zod';
import { createDatabase, type DatabaseConnection } from '$lib/server/db/testing';
import { migrate } from '$lib/server/db/testing';
import { eq } from 'drizzle-orm';
import { diaryLogs, users } from '$lib/server/db/schema';
import { loadDiaryDay } from './diary-summary';
import { DiaryEntryConflictError } from './insert-diary-entry-once';
import { logEstimate } from './log-estimate';
import { logUntrackedEntry } from './log-untracked-entry';
import { updateEstimate } from './update-diary-entry';

async function withMigratedDatabase(run: (connection: DatabaseConnection) => Promise<void>): Promise<void> {
    const directory = mkdtempSync(join(tmpdir(), 'calories-estimate-'));
    const connection = await createDatabase(join(directory, 'test.db'));
    try {
        await migrate(connection.db, { migrationsFolder: 'drizzle' });
        await run(connection);
    }
    finally {
        await connection.client.close();
        rmSync(directory, { recursive: true, force: true });
    }
}
async function insertUser(connection: DatabaseConnection, email = 'patrick@example.com'): Promise<string> {
    return (await connection.db.insert(users).values({ name: 'Patrick', email }).returning({ id: users.id }).get()).id;
}
const diaryDate = '2026-07-16';
function estimateInput(overrides: Record<string, unknown> = {}) {
    return {
        clientMutationId: crypto.randomUUID(),
        name: 'Burrito',
        diaryDate,
        mealSlot: 'dinner' as const,
        energyKcal: '900',
        proteinG: '40',
        carbsG: '100',
        fatG: '35',
        ...overrides
    };
}
describe('estimates', () => {
    it('counts toward the day and treats blank macros as zero', async () => {
        await withMigratedDatabase(async ({ db, ...rest }) => {
            const userId = await insertUser({ db, ...rest });
            await logEstimate(db, userId, estimateInput());
            const { entry } = await logEstimate(db, userId, estimateInput({ name: 'Chips', energyKcal: '350', proteinG: '', carbsG: ' ', fatG: '' }));
            expect(entry).toMatchObject({ foodId: null, foodBrand: 'Estimate', untracked: false, energyMkcal: 350_000, proteinMg: 0, carbsMg: 0, fatMg: 0 });
            expect((await loadDiaryDay(db, userId, diaryDate)).totals).toMatchObject({ energyMkcal: 1_250_000, proteinMg: 40_000, carbsMg: 100_000, fatMg: 35_000 });
        });
    });
    it('requires calories', async () => {
        await withMigratedDatabase(async (connection) => {
            const userId = await insertUser(connection);
            await expect(logEstimate(connection.db, userId, estimateInput({ energyKcal: '' }))).rejects.toThrow(ZodError);
        });
    });
    it('replays the same request once and rejects a changed one', async () => {
        await withMigratedDatabase(async (connection) => {
            const userId = await insertUser(connection);
            const input = estimateInput();
            const first = await logEstimate(connection.db, userId, input);
            expect(await logEstimate(connection.db, userId, input)).toMatchObject({ replayed: true, entry: { id: first.entry.id } });
            await expect(logEstimate(connection.db, userId, { ...input, energyKcal: '901' })).rejects.toThrow(DiaryEntryConflictError);
            await expect(logUntrackedEntry(connection.db, userId, input)).rejects.toThrow(DiaryEntryConflictError);
            expect(await connection.db.select().from(diaryLogs).all()).toHaveLength(1);
        });
    });
    it('replaces the guess when edited', async () => {
        await withMigratedDatabase(async (connection) => {
            const userId = await insertUser(connection);
            const { entry } = await logEstimate(connection.db, userId, estimateInput());
            // An amount is meaningless without a weight, so it is ignored.
            const updated = await updateEstimate(connection.db, userId, entry.id, estimateInput({ name: 'Big burrito', energyKcal: '1100', mealSlot: 'lunch', amount: '5' }));
            expect(updated).toMatchObject({ foodName: 'Big burrito', mealSlot: 'lunch', energyMkcal: 1_100_000, energyMkcalPerBasis: 1_100_000, portionKind: 'serving', resolvedAmount: 1_000 });
        });
    });
    it('changes the weight of a measured estimate and scales its other nutrients', async () => {
        await withMigratedDatabase(async (connection) => {
            const userId = await insertUser(connection);
            const { entry } = await logEstimate(connection.db, userId, estimateInput());
            // As logged by an AI connector: 400 g with fibre.
            await connection.db.update(diaryLogs).set({
                portionKind: 'unit', portionLabel: '1 g', portionCountMilli: 400_000, basisAmount: 400_000, resolvedAmount: 400_000,
                additionalNutritionPerBasisJson: { fibreMg: 10_000 }, additionalNutritionTotalJson: { fibreMg: 10_000 }
            }).where(eq(diaryLogs.id, entry.id));
            const updated = await updateEstimate(connection.db, userId, entry.id, estimateInput({ energyKcal: '450', amount: '200' }));
            expect(updated).toMatchObject({
                portionKind: 'unit', portionAmount: 1_000, portionCountMilli: 200_000, basisAmount: 200_000, resolvedAmount: 200_000,
                energyMkcal: 450_000, energyMkcalPerBasis: 450_000, additionalNutritionTotalJson: { fibreMg: 5_000 }
            });
        });
    });
    it('does not edit other kinds of entries or another user\u2019s estimate', async () => {
        await withMigratedDatabase(async (connection) => {
            const userId = await insertUser(connection);
            const otherId = await insertUser(connection, 'other@example.com');
            const untracked = await logUntrackedEntry(connection.db, userId, estimateInput());
            await expect(updateEstimate(connection.db, userId, untracked.entry.id, estimateInput())).rejects.toThrow(RangeError);
            const { entry } = await logEstimate(connection.db, userId, estimateInput());
            await expect(updateEstimate(connection.db, otherId, entry.id, estimateInput())).rejects.toThrow('Diary entry not found');
        });
    });
});
