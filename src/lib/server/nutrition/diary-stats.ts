import type { ReadDatabase } from '$lib/server/db/connection';
import { diaryLogs, nutritionGoals, type NutritionGoal } from '$lib/server/db/schema';
import { and, asc, between, desc, eq, isNull, like, lte, or, sql } from 'drizzle-orm';

export interface DateRange {
  start: string;
  end: string;
}

const totals = {
  energyMkcal: sql<number>`sum(${diaryLogs.energyMkcal})`,
  proteinMg: sql<number>`sum(${diaryLogs.proteinMg})`,
  carbsMg: sql<number>`sum(${diaryLogs.carbsMg})`,
  fatMg: sql<number>`sum(${diaryLogs.fatMg})`
};

function activeBetween(userId: string, range: DateRange) {
  return and(
    eq(diaryLogs.userId, userId),
    between(diaryLogs.diaryDate, range.start, range.end),
    isNull(diaryLogs.deletedAt)
  );
}

/** One row per day that has entries, oldest first, with the goal in force on that day. */
export async function loadDailyTotals(db: ReadDatabase, userId: string, range: DateRange) {
  const days = await db
    .select({
      date: diaryLogs.diaryDate,
      ...totals,
      untrackedCount: sql<number>`sum(${diaryLogs.untracked})`
    })
    .from(diaryLogs)
    .where(activeBetween(userId, range))
    .groupBy(diaryLogs.diaryDate)
    .orderBy(asc(diaryLogs.diaryDate))
    .all();
  const goals = await db
    .select()
    .from(nutritionGoals)
    .where(and(eq(nutritionGoals.userId, userId), lte(nutritionGoals.effectiveFrom, range.end)))
    .orderBy(desc(nutritionGoals.effectiveFrom))
    .all();

  return days.map((day) => ({
    ...day,
    goal: goals.find((goal): goal is NutritionGoal => goal.effectiveFrom <= day.date) ?? null
  }));
}

/** Diary entries whose food name or brand contains the query, newest first. */
export async function searchDiaryEntries(
  db: ReadDatabase,
  userId: string,
  range: DateRange,
  query: string,
  limit: number
) {
  return db
    .select()
    .from(diaryLogs)
    .where(and(
      activeBetween(userId, range),
      query === ''
        ? undefined
        : or(like(diaryLogs.foodName, `%${query}%`), like(diaryLogs.foodBrand, `%${query}%`))
    ))
    .orderBy(desc(diaryLogs.diaryDate), desc(diaryLogs.loggedAt), desc(diaryLogs.id))
    .limit(limit)
    .all();
}

export const foodRankings = ['times_logged', 'kcal', 'protein', 'carbs', 'fat'] as const;
export type FoodRanking = (typeof foodRankings)[number];

/** Foods ranked by how often they were logged or how much they contributed. */
export async function rankLoggedFoods(
  db: ReadDatabase,
  userId: string,
  range: DateRange,
  ranking: FoodRanking,
  limit: number
) {
  const timesLogged = sql<number>`count(*)`;
  const order = {
    times_logged: timesLogged,
    kcal: totals.energyMkcal,
    protein: totals.proteinMg,
    carbs: totals.carbsMg,
    fat: totals.fatMg
  }[ranking];

  return db
    .select({
      foodId: diaryLogs.foodId,
      // A renamed food keeps its old name on old entries; show the latest one.
      name: sql<string>`substr(max(printf('%015d', ${diaryLogs.loggedAt}) || ${diaryLogs.foodName}), 16)`,
      timesLogged,
      ...totals
    })
    .from(diaryLogs)
    .where(and(activeBetween(userId, range), eq(diaryLogs.untracked, false)))
    // Estimates have no food, so they group by name.
    .groupBy(sql`coalesce(${diaryLogs.foodId}, lower(${diaryLogs.foodName}))`)
    .orderBy(desc(order), asc(diaryLogs.foodName))
    .limit(limit)
    .all();
}
