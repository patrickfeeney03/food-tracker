import * as z from 'zod';
import { mealSlots } from './constants';
import { inputLimits } from './input-limits';
import { mealShortcutItemInputSchema } from './meal-shortcut-input';
import { calendarDateString } from './portion-input';

export const batchScheduleSchema = z.object({
  startDate: calendarDateString,
  mealSlot: z.enum(mealSlots)
});

const portionCountMessage = `Choose between 1 and ${inputLimits.batch.portionCount.max} portions`;

const batchFields = {
  name: z.string().trim().min(1, 'Name is required').max(inputLimits.mealShortcut.name.maxLength),
  portionCount: z.coerce.number(portionCountMessage).int(portionCountMessage).min(1, portionCountMessage)
    .max(inputLimits.batch.portionCount.max, portionCountMessage),
  items: z.array(mealShortcutItemInputSchema).min(1).max(inputLimits.batch.items.max),
  schedule: batchScheduleSchema.nullable()
};

export const createBatchInputSchema = z.object({
  clientMutationId: z.uuid('Must be a valid mutation ID'),
  ...batchFields
});

export const updateBatchInputSchema = z.object({
  expectedUpdatedAt: z.string().trim().regex(/^\d+$/, 'Batch version is missing'),
  ...batchFields
});

export type CreateBatchInput = z.infer<typeof createBatchInputSchema>;
export type UpdateBatchInput = z.infer<typeof updateBatchInputSchema>;
export type BatchSchedule = z.infer<typeof batchScheduleSchema>;
