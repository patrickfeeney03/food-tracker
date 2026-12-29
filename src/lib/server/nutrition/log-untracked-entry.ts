import { logUntrackedEntryInputSchema } from '$lib/nutrition/untracked-entry-input';
import type { AppDatabase } from '$lib/server/db/connection';
import { buildUntrackedDiaryLogValues } from './diary-entry';
import { insertDiaryEntryOnce } from './insert-diary-entry-once';

export async function logUntrackedEntry(db: AppDatabase, userId: string, rawInput: unknown) {
  const input = logUntrackedEntryInputSchema.parse(rawInput);
  return insertDiaryEntryOnce(db, buildUntrackedDiaryLogValues(userId, input));
}
