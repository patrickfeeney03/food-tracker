import { ESTIMATE_BRAND } from '$lib/nutrition/estimate';
import type { MealSlot } from '$lib/nutrition/constants';
import { createFoodSchema } from '$lib/nutrition/food-input';
import { logFoodInputSchema } from '$lib/nutrition/portion-input';
import type { AppDatabase } from '$lib/server/db/connection';
import { diaryLogs, type DiaryLog, type Food } from '$lib/server/db/schema';
import { buildDiaryLogValues } from './diary-entry';
import { mapFoodInput } from './food-mapper';

/**
 * Logs estimated foods (for example from a photo of a plate) straight to the diary.
 * They are one-offs, so they carry their own nutrition snapshot instead of adding a
 * catalogue food. Each item's nutrition is for the whole amount eaten, which makes the
 * amount its basis: correcting the amount later rescales it like any other entry.
 */
export async function logEstimatedMeal(
  db: AppDatabase,
  userId: string,
  target: { diaryDate: string; mealSlot: MealSlot },
  rawItems: readonly [Record<string, unknown>, ...Record<string, unknown>[]]
): Promise<DiaryLog[]> {
  const now = Date.now();
  const inserts = rawItems.map((rawItem, index) => {
    const item = createFoodSchema.parse({ ...rawItem, brand: ESTIMATE_BRAND });
    const log = logFoodInputSchema.parse({
      ...target,
      clientMutationId: crypto.randomUUID(),
      portionKind: 'unit',
      portionCount: item.basisAmount
    });
    const timestamp = new Date(now);
    const snapshot = {
      ...mapFoodInput(item),
      id: '',
      userId,
      createdAt: timestamp,
      updatedAt: timestamp,
      deletedAt: null
    } as Food;

    return db.insert(diaryLogs).values({
      ...buildDiaryLogValues(snapshot, log),
      id: crypto.randomUUID(),
      foodId: null,
      // Keeps the items in the order given; the diary sorts by this.
      loggedAt: new Date(now + index)
    }).returning();
  });

  const [first, ...rest] = inserts;
  return (await db.batch([first!, ...rest])).flat();
}
