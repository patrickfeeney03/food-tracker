import { requireUser } from '$lib/server/auth/require-user';
import { updateBatch } from '$lib/server/nutrition/batch';
import { saveBatch } from '$lib/server/nutrition/batch-save';
import type { RequestHandler } from './$types';

export const PUT: RequestHandler = async ({ locals, params, request }) => {
  const user = requireUser(locals);
  const input: unknown = await request.json().catch(() => null);
  return saveBatch(locals, user.id, () => updateBatch(locals.db, user.id, params.batchId, input));
};
