import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { shiftDate, todayInDublin } from '$lib/date';
import { diaryLogs, foods, users } from '$lib/server/db/schema';
import { createDatabase, type DatabaseConnection } from '$lib/server/db/testing';
import { createBatch } from '$lib/server/nutrition/batch';
import { createMealShortcut } from '$lib/server/nutrition/meal-shortcut';
import { createMcpServer } from './tools';

const today = todayInDublin();
const log = { info: vi.fn(), error: vi.fn() };

// Every test gets its own user, so one database can serve the whole file.
let connection: DatabaseConnection;
let userId: string;

beforeAll(async () => { connection = await createDatabase(); });
afterAll(async () => { await connection.client.close(); });
beforeEach(async () => {
  vi.clearAllMocks();
  userId = await insertUser();
});

async function insertUser(): Promise<string> {
  const email = `${crypto.randomUUID()}@example.com`;
  return (await connection.db.insert(users).values({ name: 'Test', email }).returning().get()).id;
}

async function connect(options: { canEdit?: boolean; as?: string } = {}) {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  const server = createMcpServer(connection.db, options.as ?? userId, {
    canEdit: options.canEdit ?? true,
    log
  });
  const client = new Client({ name: 'test', version: '1' });
  await Promise.all([server.connect(serverSide), client.connect(clientSide)]);
  return client;
}

type Client_ = Awaited<ReturnType<typeof connect>>;

async function callRaw(client: Client_, name: string, args: Record<string, unknown> = {}) {
  const result = await client.callTool({ name, arguments: args });
  const [content] = result.content as [{ text: string }];
  return { isError: result.isError === true, text: content.text };
}

// Tool results are JSON of many shapes; assertions check them.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
async function call(client: Client_, name: string, args: Record<string, unknown> = {}): Promise<any> {
  const { isError, text } = await callRaw(client, name, args);
  if (isError) throw new Error(`${name} failed: ${text}`);
  return JSON.parse(text);
}

const label = {
  name: 'Skyr',
  brand: 'Dairy Co',
  barcode: '5391234567890',
  unit: 'g',
  nutrition_per: 100,
  kcal: 62.5,
  protein_g: 11,
  carbs_g: 3.7,
  fat_g: 0.2,
  salt_g: 0.13,
  serving_size: 150,
  container_size: 450
};

describe('MCP tools', () => {
  it('offers only read tools without edit access', async () => {
    const { tools } = await (await connect({ canEdit: false })).listTools();
    expect(tools.map((tool) => tool.name).sort()).toEqual([
      'get_diary', 'get_food', 'get_nutrition_history', 'get_top_foods',
      'list_saved_meals', 'search_diary', 'search_foods'
    ]);
    expect(tools.every((tool) => tool.annotations?.readOnlyHint)).toBe(true);

    const editTools = (await (await connect()).listTools()).tools
      .filter((tool) => !tool.annotations?.readOnlyHint);
    expect(editTools.map((tool) => tool.name).sort()).toEqual([
      'create_food', 'delete_diary_entry', 'delete_food', 'log_estimated_meal', 'log_food',
      'log_saved_meal', 'log_untracked', 'set_daily_target', 'update_diary_entry', 'update_food'
    ]);
  });

  it('saves a food from label values, converts salt, and logs it in the same step', async () => {
    const client = await connect();
    const created = await call(client, 'create_food', {
      ...label,
      log: { meal: 'breakfast', amount: 1, measure: 'serving' }
    });

    expect(created.food).toMatchObject({
      name: 'Skyr', kcal: 62.5, protein_g: 11, sodium_mg: 52, serving_size: 150, container_size: 450
    });
    expect(created.entry).toMatchObject({
      date: today, meal: 'breakfast', amount: '150 g', kcal: 94, protein_g: 16.5
    });
    const stored = await connection.db.select().from(foods).where(eq(foods.userId, userId)).get();
    expect(stored).toMatchObject({
      amountUnit: 'mg', basisAmount: 100_000, energyMkcalPerBasis: 62_500,
      additionalNutritionJson: { sodiumMg: 52 }
    });
  });

  it('saves a food without logging it and refuses a second one with the same barcode', async () => {
    const client = await connect();
    expect((await call(client, 'create_food', label)).entry).toBeUndefined();
    expect(await connection.db.select().from(diaryLogs).where(eq(diaryLogs.userId, userId)).all())
      .toHaveLength(0);

    const duplicate = await callRaw(client, 'create_food', label);
    expect(duplicate).toEqual({
      isError: true,
      text: 'This barcode is already assigned to another active food.'
    });
    expect((await call(client, 'search_foods', { query: label.barcode })).foods).toHaveLength(1);
  });

  it('updates only the given fields of a food and clears those set to null', async () => {
    const client = await connect();
    const { food } = await call(client, 'create_food', { ...label, sugar_g: 3.5 });
    const { food: updated } = await call(client, 'update_food', {
      food_id: food.food_id, kcal: 65, brand: null, salt_g: null
    });

    expect(updated).toEqual({ ...food, kcal: 65, brand: undefined, sodium_mg: undefined });
    expect(updated.sugar_g).toBe(3.5);
  });

  it('deletes a food but keeps its diary entries', async () => {
    const client = await connect();
    const { food } = await call(client, 'create_food', {
      ...label, log: { meal: 'lunch', amount: 100 }
    });
    await call(client, 'delete_food', { food_id: food.food_id });

    expect((await call(client, 'search_foods')).foods).toEqual([]);
    expect((await call(client, 'get_diary')).meals.lunch.entries).toHaveLength(1);
  });

  it('logs an estimated meal without saving foods, and rescales it when corrected', async () => {
    const client = await connect();
    await call(client, 'set_daily_target', { kcal: 2000, protein_g: 150, carbs_g: 200, fat_g: 70 });
    const logged = await call(client, 'log_estimated_meal', {
      meal: 'dinner',
      items: [
        { name: 'Grilled chicken', amount: 180, kcal: 297, protein_g: 55.8, carbs_g: 0, fat_g: 6.5 },
        { name: 'Rice', amount: 200, kcal: 260, protein_g: 5.4, carbs_g: 56, fat_g: 0.6, salt_g: 0.5 },
        { name: 'Orange juice', amount: 250, unit: 'ml', kcal: 112, protein_g: 1.7, carbs_g: 26, fat_g: 0.5 }
      ]
    });

    expect(logged.entries.map((entry: { name: string; amount: string; estimated: boolean }) =>
      [entry.name, entry.amount, entry.estimated])).toEqual([
      ['Grilled chicken', '180 g', true], ['Rice', '200 g', true], ['Orange juice', '250 ml', true]
    ]);
    expect(logged.day.totals).toEqual({ kcal: 669, protein_g: 62.9, carbs_g: 82, fat_g: 7.6 });
    expect(logged.day.left).toEqual({ kcal: 1331, protein_g: 87.1, carbs_g: 118, fat_g: 62.4 });
    expect((await call(client, 'search_foods')).foods).toEqual([]);

    const { entry } = await call(client, 'update_diary_entry', {
      entry_id: logged.entries[1].entry_id, amount: 100
    });
    expect(entry).toMatchObject({ amount: '100 g', kcal: 130, carbs_g: 28, sodium_mg: 100 });
  });

  it('writes nothing when one estimated item is invalid', async () => {
    const client = await connect();
    const item = { name: 'Soup', amount: 300, kcal: 150, protein_g: 5, carbs_g: 20, fat_g: 5 };
    const result = await callRaw(client, 'log_estimated_meal', {
      meal: 'lunch', items: [item, { ...item, kcal: -1 }]
    });
    expect(result.isError).toBe(true);
    expect(await connection.db.select().from(diaryLogs).where(eq(diaryLogs.userId, userId)).all())
      .toHaveLength(0);
  });

  it('logs, moves, edits and deletes diary entries', async () => {
    const client = await connect();
    const { food } = await call(client, 'create_food', label);
    const { entry } = await call(client, 'log_food', {
      food_id: food.food_id, meal: 'breakfast', date: '2026-07-01', amount: 2, measure: 'serving'
    });
    expect(entry.amount).toBe('300 g');

    // Moving it keeps the portion; a bare amount means grams, not servings.
    const moved = await call(client, 'update_diary_entry', {
      entry_id: entry.entry_id, date: '2026-07-02', meal: 'snacks'
    });
    expect(moved.entry).toMatchObject({ date: '2026-07-02', meal: 'snacks', amount: '300 g' });
    const resized = await call(client, 'update_diary_entry', { entry_id: entry.entry_id, amount: 200 });
    expect(resized.entry).toMatchObject({ amount: '200 g', kcal: 125, date: '2026-07-02' });

    const deleted = await call(client, 'delete_diary_entry', { entry_id: entry.entry_id });
    expect(deleted.day.totals.kcal).toBe(0);
    expect((await callRaw(client, 'delete_diary_entry', { entry_id: entry.entry_id })).isError).toBe(true);
  });

  it('logs and renames untracked food without affecting totals', async () => {
    const client = await connect();
    const { entry } = await call(client, 'log_untracked', { name: 'Cake', meal: 'snacks' });
    const renamed = await call(client, 'update_diary_entry', { entry_id: entry.entry_id, name: 'Birthday cake' });
    expect(renamed.entry).toMatchObject({ name: 'Birthday cake', untracked: true });
    expect((await callRaw(client, 'update_diary_entry', { entry_id: entry.entry_id, amount: 50 })).text)
      .toBe('An untracked entry has no amount to change.');
    expect((await call(client, 'get_diary')).totals.kcal).toBe(0);
  });

  it('lists and logs meal shortcuts and batch portions', async () => {
    const client = await connect();
    const { food } = await call(client, 'create_food', label);
    const items = [{ foodId: food.food_id, amount: '400' }];
    await createMealShortcut(connection.db, userId, {
      clientMutationId: crypto.randomUUID(), name: 'Big skyr', items
    });
    await createBatch(connection.db, userId, {
      clientMutationId: crypto.randomUUID(), name: 'Skyr prep', portionCount: '4', items, schedule: null
    });

    const saved = await call(client, 'list_saved_meals');
    expect(saved.shortcuts).toMatchObject([{ name: 'Big skyr', kcal: 250, items: [{ amount: '400 g' }] }]);
    expect(saved.batches).toMatchObject([{ name: 'Skyr prep', portions_left: 4, kcal_per_portion: 63 }]);

    const batchId = saved.batches[0].saved_meal_id;
    const logged = await call(client, 'log_saved_meal', { saved_meal_id: batchId, meal: 'lunch' });
    expect(logged.entries).toMatchObject([{ name: 'Skyr', amount: '100 g' }]);
    expect((await call(client, 'list_saved_meals')).batches[0].portions_left).toBe(3);
  });

  it('answers questions about a period', async () => {
    const client = await connect();
    await call(client, 'set_daily_target', {
      kcal: 1800, protein_g: 140, carbs_g: 180, fat_g: 60, effective_from: '2026-06-01'
    });
    await call(client, 'set_daily_target', {
      kcal: 2200, protein_g: 160, carbs_g: 220, fat_g: 70, effective_from: '2026-07-02'
    });
    const { food } = await call(client, 'create_food', label);
    const skyr = { food_id: food.food_id, meal: 'breakfast', amount: 100 };
    await call(client, 'log_food', { ...skyr, date: '2026-07-01' });
    await call(client, 'log_food', { ...skyr, date: '2026-07-03' });
    await call(client, 'log_estimated_meal', {
      meal: 'dinner', date: '2026-07-03',
      items: [{ name: 'Pizza', amount: 400, kcal: 1000, protein_g: 40, carbs_g: 120, fat_g: 40 }]
    });
    const period = { start: '2026-07-01', end: '2026-07-31' };

    const history = await call(client, 'get_nutrition_history', period);
    expect(history.days.map((day: { date: string; kcal: number; target: { kcal: number } }) =>
      [day.date, day.kcal, day.target.kcal])).toEqual([['2026-07-01', 63, 1800], ['2026-07-03', 1063, 2200]]);
    expect(history).toMatchObject({ days_logged: 2, average_per_logged_day: { kcal: 563, protein_g: 31 } });

    const byCount = await call(client, 'get_top_foods', period);
    expect(byCount.foods).toMatchObject([{ name: 'Skyr', times_logged: 2 }, { name: 'Pizza', times_logged: 1 }]);
    const byEnergy = await call(client, 'get_top_foods', { ...period, rank_by: 'kcal' });
    expect(byEnergy.foods[0]).toMatchObject({ name: 'Pizza', kcal: 1000 });

    const search = await call(client, 'search_diary', { ...period, query: 'sky' });
    expect(search.entries.map((entry: { date: string }) => entry.date)).toEqual(['2026-07-03', '2026-07-01']);
  });

  it('rejects impossible dates and ranges with a usable message', async () => {
    const client = await connect();
    expect((await callRaw(client, 'get_diary', { date: '2026-02-31' })).isError).toBe(true);
    expect((await callRaw(client, 'get_nutrition_history', { start: '2026-02-02', end: '2026-02-01' })).text)
      .toBe('The start date must not be after the end date.');
    expect((await callRaw(client, 'get_nutrition_history', { start: '2020-01-01', end: '2026-01-01' })).text)
      .toContain('at most 366 days');
    expect((await callRaw(client, 'set_daily_target', {
      kcal: 2000, protein_g: 1, carbs_g: 1, fat_g: 1, effective_from: shiftDate(today, 1)
    })).text).toBe('Your first goal cannot start in the future.');
  });

  it("never reads or changes another user's data", async () => {
    const owner = await connect();
    const { food, entry } = await call(owner, 'create_food', {
      ...label, log: { meal: 'lunch', amount: 100 }
    });
    const stranger = await connect({ as: await insertUser() });

    expect((await call(stranger, 'search_foods')).foods).toEqual([]);
    expect((await call(stranger, 'search_diary')).entries).toEqual([]);
    expect((await call(stranger, 'get_top_foods')).foods).toEqual([]);
    expect((await call(stranger, 'get_nutrition_history')).days).toEqual([]);
    for (const [name, args] of [
      ['get_food', { food_id: food.food_id }],
      ['update_food', { food_id: food.food_id, kcal: 1 }],
      ['delete_food', { food_id: food.food_id }],
      ['log_food', { food_id: food.food_id, meal: 'lunch', amount: 1 }],
      ['update_diary_entry', { entry_id: entry.entry_id, amount: 1 }],
      ['delete_diary_entry', { entry_id: entry.entry_id }]
    ] as const) {
      expect((await callRaw(stranger, name, args)).isError, name).toBe(true);
    }
    expect((await call(owner, 'get_diary')).totals.kcal).toBe(63);
  });

  it('hides unexpected failures from the client and logs them', async () => {
    const client = await connect({ as: undefined });
    const select = vi.spyOn(connection.db, 'select').mockImplementation(() => {
      throw new Error('secret internals');
    });
    const result = await callRaw(client, 'get_diary');
    select.mockRestore();

    expect(result.isError).toBe(true);
    expect(result.text).not.toContain('secret');
    expect(log.error).toHaveBeenCalledWith('mcp.tool_failed', expect.any(Error), { tool: 'get_diary', userId });
  });
});
