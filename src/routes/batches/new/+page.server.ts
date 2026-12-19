import { shiftDate } from '$lib/date';
import { formatStoredValue } from '$lib/nutrition/math';
import { readContext } from '$lib/nutrition/navigation-context';
import { requireUser } from '$lib/server/auth/require-user';
import { BatchNotFoundError, loadBatchDraft, searchBatchFoods } from '$lib/server/nutrition/batch';
import { error } from '@sveltejs/kit';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
  const user = requireUser(locals);

  const context = readContext({
    date: url.searchParams.get('date'),
    mealSlot: url.searchParams.get('mealSlot'),
    q: url.searchParams.get('q')
  });
  if (context === undefined) return error(400, 'Invalid diary destination');

  let draft;
  try {
    draft = await loadBatchDraft(locals.db, user.id, url.searchParams.get('from') ?? undefined);
  } catch (caught) {
    if (caught instanceof BatchNotFoundError) return error(404, 'Batch not found');
    throw caught;
  }
  const foods = await searchBatchFoods(locals.db, user.id);

  return {
    context,
    foods,
    values: {
      clientMutationId: draft.clientMutationId,
      name: draft.name,
      portionCount: draft.portionCount,
      startDate: shiftDate(context.date, 1),
      scheduleMealSlot: 'lunch',
      items: draft.items.map((item, index) => ({
        key: `draft-${index}`,
        foodId: item.foodId,
        foodName: item.foodName,
        foodBrand: item.foodBrand,
        amountUnit: item.amountUnit,
        amount: formatStoredValue(BigInt(item.defaultAmount), 3),
        blocked: false
      }))
    }
  };
};
