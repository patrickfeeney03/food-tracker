import { logEstimateInputSchema } from '$lib/nutrition/estimate-input';
import type { AppDatabase } from '$lib/server/db/connection';
import { buildEstimateDiaryLogValues } from './diary-entry';
import { insertDiaryEntryOnce } from './insert-diary-entry-once';

export async function logEstimate(db: AppDatabase, userId: string, rawInput: unknown) {
  const input = logEstimateInputSchema.parse(rawInput);
  return insertDiaryEntryOnce(db, buildEstimateDiaryLogValues(userId, input));
}
