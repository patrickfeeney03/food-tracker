import * as z from 'zod';
import { createFoodSchema } from './food-input';
import { logUntrackedEntryInputSchema } from './untracked-entry-input';

const { energyKcal, proteinG, carbsG, fatG, servingAmount } = createFoodSchema.shape;

// Macros are often unknown when guessing, so a blank one counts as zero.
const blankAsZero = (schema: typeof proteinG) =>
  z.string().transform((value) => value.trim() || '0').pipe(schema);

// Nutrition is for everything eaten, not per 100 g.
export const logEstimateInputSchema = logUntrackedEntryInputSchema.extend({
  energyKcal,
  proteinG: blankAsZero(proteinG),
  carbsG: blankAsZero(carbsG),
  fatG: blankAsZero(fatG)
});

export const editEstimateInputSchema = logEstimateInputSchema
  .omit({ clientMutationId: true })
  // Only sent for estimates that have a weight or volume.
  .extend({ amount: servingAmount });

export type LogEstimateInput = z.output<typeof logEstimateInputSchema>;
export type EditEstimateInput = z.output<typeof editEstimateInputSchema>;
