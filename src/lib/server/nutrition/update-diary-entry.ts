import { ESTIMATE_BRAND } from "$lib/nutrition/estimate";
import { editEstimateInputSchema } from "$lib/nutrition/estimate-input";
import { editDiaryEntryInputSchema, type EditDiaryEntryInput } from "$lib/nutrition/portion-input";
import { editUntrackedEntryInputSchema, type EditUntrackedEntryInput } from "$lib/nutrition/untracked-entry-input";
import type { AppDatabase } from "$lib/server/db/connection";
import { diaryLogs, type DiaryLog } from "$lib/server/db/schema";
import { and, eq, isNull } from "drizzle-orm";
import {
  buildDiaryLogUpdateValues,
  buildEstimateDiaryLogUpdateValues,
  buildUntrackedDiaryLogUpdateValues
} from "./diary-entry";
import { getActiveDiaryEntry } from "./diary-entry-query";

export class DiaryEntryNotFoundError extends Error {
  constructor() {
    super('Diary entry not found');
    this.name = 'DiaryEntryNotFoundError';
  }
}

export async function updateDiaryEntry(
  db: AppDatabase,
  userId: string,
  entryId: string,
  rawInput: EditDiaryEntryInput,
  updatedAt = new Date()
): Promise<DiaryLog> {
  const input = editDiaryEntryInputSchema.parse(rawInput);
  const entry = await getActiveDiaryEntry(db, userId, entryId);

  if (entry === undefined) {
    throw new DiaryEntryNotFoundError();
  }

  return db
    .update(diaryLogs)
    .set(
      buildDiaryLogUpdateValues(
        entry,
        input,
        updatedAt
      )
    )
    .where(
      and(
        eq(diaryLogs.id, entryId),
        eq(diaryLogs.userId, userId),
        isNull(diaryLogs.deletedAt)
      )
    )
    .returning()
    .get();
}

export async function updateUntrackedEntry(
  db: AppDatabase,
  userId: string,
  entryId: string,
  rawInput: EditUntrackedEntryInput,
  updatedAt = new Date()
): Promise<DiaryLog> {
  const input = editUntrackedEntryInputSchema.parse(rawInput);
  const entry = await getActiveDiaryEntry(db, userId, entryId);

  if (entry === undefined) {
    throw new DiaryEntryNotFoundError();
  }

  const updated = await db
    .update(diaryLogs)
    .set(buildUntrackedDiaryLogUpdateValues(entry, input, updatedAt))
    .where(
      and(
        eq(diaryLogs.id, entryId),
        eq(diaryLogs.userId, userId),
        eq(diaryLogs.untracked, true),
        isNull(diaryLogs.deletedAt)
      )
    )
    .returning()
    .get();

  if (updated === undefined) {
    throw new DiaryEntryNotFoundError();
  }

  return updated;
}

export async function updateEstimate(
  db: AppDatabase,
  userId: string,
  entryId: string,
  rawInput: unknown,
  updatedAt = new Date()
): Promise<DiaryLog> {
  const input = editEstimateInputSchema.parse(rawInput);
  const entry = await getActiveDiaryEntry(db, userId, entryId);

  if (entry === undefined) {
    throw new DiaryEntryNotFoundError();
  }

  const updated = await db
    .update(diaryLogs)
    .set(buildEstimateDiaryLogUpdateValues(entry, input, updatedAt))
    .where(
      and(
        eq(diaryLogs.id, entryId),
        eq(diaryLogs.userId, userId),
        isNull(diaryLogs.foodId),
        eq(diaryLogs.foodBrand, ESTIMATE_BRAND),
        isNull(diaryLogs.deletedAt)
      )
    )
    .returning()
    .get();

  if (updated === undefined) {
    throw new DiaryEntryNotFoundError();
  }

  return updated;
}
