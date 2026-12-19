import type { MealShortcut } from '$lib/server/db/schema';
import { error, json } from '@sveltejs/kit';
import * as z from 'zod';
import {
  BatchNotFoundError,
  BatchPortionCountTooLowError,
  MealShortcutBlockedError,
  MealShortcutCreateConflictError,
  MealShortcutEditConflictError
} from './batch';
import { listLoggedPortions } from './batch-portions';

/** Runs an editor autosave and answers with what the editor needs for its next save. */
export async function saveBatch(
  { db, log }: App.Locals,
  userId: string,
  save: () => Promise<{ batch: MealShortcut }>
): Promise<Response> {
  try {
    const { batch } = await save();
    const portions = await listLoggedPortions(db, userId, batch.id);
    log.info('batch.saved', { batchId: batch.id, portionCount: batch.portionCount, loggedCount: portions.length });
    return json({
      batchId: batch.id,
      updatedAt: String(batch.updatedAt.getTime()),
      loggedPortions: portions.map(({ diaryDate, mealSlot }) => ({ diaryDate, mealSlot }))
    });
  } catch (caught) {
    if (caught instanceof z.ZodError) error(400, caught.issues[0]?.message ?? 'Invalid batch');
    if (caught instanceof BatchNotFoundError) error(404, caught.message);
    if (
      caught instanceof MealShortcutCreateConflictError ||
      caught instanceof MealShortcutEditConflictError ||
      caught instanceof MealShortcutBlockedError ||
      caught instanceof BatchPortionCountTooLowError ||
      caught instanceof RangeError
    ) error(409, caught.message);
    throw caught;
  }
}
