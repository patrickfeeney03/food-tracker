import type { AppDatabase } from '$lib/server/db/connection';
import { diaryLogs, type DiaryLog, type NewDiaryLog } from '$lib/server/db/schema';
import { getDiaryEntryByClientMutation } from './diary-entry-query';

export class DiaryEntryConflictError extends Error {
  constructor() {
    super('This request was already used for a different diary entry. Reload before trying again.');
    this.name = 'DiaryEntryConflictError';
  }
}

const comparedFields = [
  'untracked', 'foodId', 'foodBrand', 'foodName', 'diaryDate', 'mealSlot',
  'energyMkcal', 'proteinMg', 'carbsMg', 'fatMg'
] as const satisfies (keyof DiaryLog)[];

/** Inserts an entry that has no saved food, or returns it when the same request is repeated. */
export async function insertDiaryEntryOnce(
  db: AppDatabase,
  values: NewDiaryLog & { clientMutationId: string }
) {
  const findExisting = async () => {
    const entry = await getDiaryEntryByClientMutation(db, values.userId, values.clientMutationId);
    if (entry === undefined) return undefined;
    if (comparedFields.some((field) => entry[field] !== values[field])) {
      throw new DiaryEntryConflictError();
    }
    return { entry, replayed: true as const };
  };

  const existing = await findExisting();
  if (existing !== undefined) return existing;

  try {
    const entry = await db.insert(diaryLogs)
      .values({ ...values, id: crypto.randomUUID() })
      .returning()
      .get();
    return { entry, replayed: false as const };
  } catch (caught) {
    // The client mutation ID is unique per user, so a concurrent retry loses here.
    const raced = await findExisting();
    if (raced !== undefined) return raced;
    throw caught;
  }
}
