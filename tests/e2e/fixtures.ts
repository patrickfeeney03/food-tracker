import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';
import Database from 'better-sqlite3';
import { expect, test as base, type Page } from 'playwright/test';

const port = process.env.PORT || '4173';
export const BASE_URL = `http://127.0.0.1:${port}`;
export const D1_DIRECTORY = resolve(process.cwd(), `.playwright/d1-${port}`);

function findD1Database(directory: string): string {
  const files = readdirSync(directory, { recursive: true, withFileTypes: true });
  const databases = files.filter((file) => file.isFile() && file.name.endsWith('.sqlite') && file.name !== 'metadata.sqlite' && file.parentPath.includes('/d1/'));
  if (databases.length !== 1) throw new Error(`Expected one local D1 database in ${directory}, found ${databases.length}`);
  return resolve(databases[0].parentPath, databases[0].name);
}
const SESSION_DURATION_MS = 90 * 24 * 60 * 60 * 1000;

type FoodSeed = {
  userId?: string;
  name?: string;
  brand?: string | null;
  amountUnit?: 'mg' | 'ul';
  basisAmount?: number;
  servingAmount?: number | null;
  containerAmount?: number | null;
  energyMkcalPerBasis?: number;
  proteinMgPerBasis?: number;
  carbsMgPerBasis?: number;
  fatMgPerBasis?: number;
  deletedAt?: number | null;
};

export type DiaryRow = {
  id: string;
  foodId: string | null;
  diaryDate: string;
  mealSlot: string;
  foodName: string;
  amountUnit: 'mg' | 'ul';
  basisAmount: number;
  portionKind: string;
  portionAmount: number;
  portionCountMilli: number;
  resolvedAmount: number;
  energyMkcal: number;
  untracked: number;
  deletedAt: number | null;
};

type DiaryEntrySeed = {
  foodId: string;
  foodName?: string;
  diaryDate: string;
  mealSlot: string;
  energyMkcal?: number;
};

type MealShortcutSeed = {
  name?: string;
  items: {
    foodId: string;
    amount?: number;
  }[];
};

type BatchSeed = {
  name?: string;
  portionCount: number;
  items: {
    foodId: string;
    amount?: number;
  }[];
};

type AuthenticatedApp = {
  page: Page;
  db: Database.Database;
  userId: string;
  createUser: () => string;
  signInAs: (userId: string) => Promise<void>;
  createFood: (seed?: FoodSeed) => string;
  createDiaryEntry: (seed: DiaryEntrySeed) => string;
  createMealShortcut: (seed: MealShortcutSeed) => string;
  createBatch: (seed: BatchSeed) => string;
  diaryRows: () => DiaryRow[];
};

type Fixtures = {
  app: AuthenticatedApp;
};

function insertUser(db: Database.Database, trackedUserIds: string[], withGoal: boolean): string {
  const userId = randomUUID();
  const now = Date.now();
  const email = `e2e-${userId}@example.test`;
  db.prepare(`
    INSERT INTO users (id, name, email, settings_json, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(userId, 'Playwright User', email, '{}', now, now);
  db.prepare(`
    INSERT INTO auth_accounts (
      id, user_id, provider, provider_subject, email_at_link, created_at
    ) VALUES (?, ?, ?, ?, ?, ?)
  `).run(randomUUID(), userId, 'google', `google-${userId}`, email, now);

  if (withGoal) {
    db.prepare(`
      INSERT INTO nutrition_goals (
        id, user_id, effective_from, target_energy_mkcal,
        target_protein_mg, target_carbs_mg, target_fat_mg, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      randomUUID(),
      userId,
      '2000-01-01',
      2_000_000,
      150_000,
      250_000,
      70_000,
      now,
      now
    );
  }

  trackedUserIds.push(userId);
  return userId;
}

function insertSession(db: Database.Database, userId: string): string {
  const token = randomBytes(32).toString('base64url');
  const now = Date.now();
  db.prepare(`
    INSERT INTO sessions (
      id, user_id, token_hash, created_at, last_seen_at, expires_at, revoked_at, user_agent
    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    randomUUID(),
    userId,
    createHash('sha256').update(token).digest('hex'),
    now,
    now,
    now + SESSION_DURATION_MS,
    'Playwright'
  );
  return token;
}

function openDatabase(): Database.Database {
  const db = new Database(findD1Database(D1_DIRECTORY));
  db.pragma('busy_timeout = 5000');
  db.pragma('foreign_keys = ON');
  return db;
}

/** A signed-in user for tests that only send requests and need no browser. */
export async function withSessionUser(
  run: (user: { userId: string; sessionToken: string }) => Promise<void>
): Promise<void> {
  const db = openDatabase();
  const userId = insertUser(db, [], true);
  try {
    await run({ userId, sessionToken: insertSession(db, userId) });
  } finally {
    db.prepare('DELETE FROM users WHERE id = ?').run(userId);
    db.close();
  }
}

function insertFood(db: Database.Database, ownerId: string, seed: FoodSeed = {}): string {
  const foodId = randomUUID();
  const now = Date.now();
  db.prepare(`
    INSERT INTO foods (
      id, user_id, name, brand, barcode, amount_unit, basis_amount,
      serving_amount, container_amount, energy_mkcal_per_basis,
      protein_mg_per_basis, carbs_mg_per_basis, fat_mg_per_basis,
      additional_nutrition_json, notes, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, NULL, NULL, ?, ?, ?)
  `).run(
    foodId,
    seed.userId ?? ownerId,
    seed.name ?? 'Greek yoghurt',
    seed.brand ?? 'E2E Dairy',
    seed.amountUnit ?? 'mg',
    seed.basisAmount ?? 100_000,
    seed.servingAmount === undefined ? 125_000 : seed.servingAmount,
    seed.containerAmount ?? null,
    seed.energyMkcalPerBasis ?? 62_000,
    seed.proteinMgPerBasis ?? 10_000,
    seed.carbsMgPerBasis ?? 4_000,
    seed.fatMgPerBasis ?? 500,
    now,
    now,
    seed.deletedAt ?? null
  );
  return foodId;
}

function insertDiaryEntry(
  db: Database.Database,
  ownerId: string,
  seed: DiaryEntrySeed
): string {
  const entryId = randomUUID();
  const now = Date.now();
  const energyMkcal = seed.energyMkcal ?? 62_000;
  db.prepare(`
    INSERT INTO diary_logs (
      id, user_id, food_id, diary_date, meal_slot,
      client_mutation_id, client_request_fingerprint,
      food_name, food_brand, amount_unit, basis_amount,
      energy_mkcal_per_basis, protein_mg_per_basis,
      carbs_mg_per_basis, fat_mg_per_basis,
      additional_nutrition_per_basis_json,
      portion_kind, portion_label, portion_amount, portion_count_milli,
      resolved_amount, energy_mkcal, protein_mg, carbs_mg, fat_mg,
      additional_nutrition_total_json, logged_at, created_at, updated_at, deleted_at
    ) VALUES (
      ?, ?, ?, ?, ?,
      ?, '',
      ?, 'E2E Dairy', 'mg', 100000,
      62000, 10000, 4000, 500,
      NULL,
      'hundred', '100 g', 100000, 1000,
      100000, ?, 10000, 4000, 500,
      NULL, ?, ?, ?, NULL
    )
  `).run(
    entryId,
    ownerId,
    seed.foodId,
    seed.diaryDate,
    seed.mealSlot,
    randomUUID(),
    seed.foodName ?? 'Filler food',
    energyMkcal,
    now,
    now,
    now
  );
  return entryId;
}

function insertMealShortcut(
  db: Database.Database,
  ownerId: string,
  seed: MealShortcutSeed
): string {
  const shortcutId = randomUUID();
  const now = Date.now();
  db.prepare(`
    INSERT INTO meal_shortcuts (
      id, user_id, name, client_mutation_id, created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, NULL, ?, ?, NULL)
  `).run(shortcutId, ownerId, seed.name ?? 'Saved meal', now, now);

  seed.items.forEach((item, position) => {
    const amount = item.amount ?? 100_000;
    const portionCountMilli = Math.round((amount * 1000) / 100_000);
    db.prepare(`
      INSERT INTO meal_shortcut_items (
        id, user_id, shortcut_id, food_id, amount_unit, position, default_amount,
        default_portion_kind, default_portion_label, default_portion_amount,
        default_portion_count_milli
      ) VALUES (?, ?, ?, ?, 'mg', ?, ?, 'hundred', '100 g', 100000, ?)
    `).run(
      randomUUID(),
      ownerId,
      shortcutId,
      item.foodId,
      position,
      amount,
      portionCountMilli
    );
  });

  return shortcutId;
}

function insertBatch(db: Database.Database, ownerId: string, seed: BatchSeed): string {
  const batchId = randomUUID();
  const now = Date.now();
  db.prepare(`
    INSERT INTO meal_shortcuts (
      id, user_id, name, kind, portion_count, client_mutation_id,
      created_at, updated_at, deleted_at
    ) VALUES (?, ?, ?, 'batch', ?, NULL, ?, ?, NULL)
  `).run(batchId, ownerId, seed.name ?? 'Saved batch', seed.portionCount, now, now);

  seed.items.forEach((item, position) => {
    const amount = item.amount ?? 100_000;
    db.prepare(`
      INSERT INTO meal_shortcut_items (
        id, user_id, shortcut_id, food_id, amount_unit, position, default_amount,
        default_portion_kind, default_portion_label, default_portion_amount,
        default_portion_count_milli
      ) VALUES (?, ?, ?, ?, 'mg', ?, ?, 'unit', '1 g', 1000, ?)
    `).run(randomUUID(), ownerId, batchId, item.foodId, position, amount, amount);
  });

  return batchId;
}

export const test = base.extend<Fixtures>({
  app: async ({ browser }, use) => {
    const db = openDatabase();
    const trackedUserIds: string[] = [];
    const userId = insertUser(db, trackedUserIds, true);
    const token = insertSession(db, userId);

    const context = await browser.newContext({ baseURL: BASE_URL, extraHTTPHeaders: { Origin: BASE_URL } });
    const signInAs = async (sessionUserId: string) => {
      const token = insertSession(db, sessionUserId);
      await context.addCookies([{
        name: 'session',
        value: token,
        url: BASE_URL,
        httpOnly: true,
        sameSite: 'Lax',
        secure: false
      }]);
    };

    await context.addCookies([{
      name: 'session',
      value: token,
      url: BASE_URL,
      httpOnly: true,
      sameSite: 'Lax',
      secure: false
    }]);
    const page = await context.newPage();

    try {
      await use({
        page,
        db,
        userId,
        createUser: () => insertUser(db, trackedUserIds, false),
        signInAs,
        createFood: (seed) => insertFood(db, userId, seed),
        createDiaryEntry: (seed) => insertDiaryEntry(db, userId, seed),
        createMealShortcut: (seed) => insertMealShortcut(db, userId, seed),
        createBatch: (seed) => insertBatch(db, userId, seed),
        diaryRows: () => db.prepare(`
          SELECT
            id,
            food_id AS foodId,
            diary_date AS diaryDate,
            meal_slot AS mealSlot,
            food_name AS foodName,
            amount_unit AS amountUnit,
            basis_amount AS basisAmount,
            portion_kind AS portionKind,
            portion_amount AS portionAmount,
            portion_count_milli AS portionCountMilli,
            resolved_amount AS resolvedAmount,
            energy_mkcal AS energyMkcal,
            untracked,
            deleted_at AS deletedAt
          FROM diary_logs
          WHERE user_id = ?
          ORDER BY logged_at, id
        `).all(userId) as DiaryRow[]
      });
    } finally {
      await context.close();
      const deleteUser = db.prepare('DELETE FROM users WHERE id = ?');
      for (const trackedUserId of trackedUserIds.reverse()) deleteUser.run(trackedUserId);
      db.close();
    }
  }
});

export { expect };
