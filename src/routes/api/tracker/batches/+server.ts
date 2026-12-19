import { requireUser } from '$lib/server/auth/require-user';
import { createBatch, listBatches } from '$lib/server/nutrition/batch';
import { saveBatch } from '$lib/server/nutrition/batch-save';
import { json, type RequestHandler } from '@sveltejs/kit';

export const GET: RequestHandler = async ({ locals }) => {
  const user = requireUser(locals);
  const { active, recent } = await listBatches(locals.db, user.id);

  return json(
    { active, recent },
    {
      headers: {
        'Cache-Control': 'private, no-store'
      }
    }
  );
};

export const POST: RequestHandler = async ({ locals, request }) => {
  const user = requireUser(locals);
  const input: unknown = await request.json().catch(() => null);
  return saveBatch(locals, user.id, () => createBatch(locals.db, user.id, input));
};
