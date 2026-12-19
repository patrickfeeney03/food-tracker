import { expect, test } from './fixtures';
import type { Page } from 'playwright/test';

const diaryDate = '2026-07-18';

function addDays(date: string, days: number): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

function expectSearchParameters(page: Page, expected: Record<string, string>) {
  const url = new URL(page.url());
  for (const [name, value] of Object.entries(expected)) {
    expect(url.searchParams.get(name)).toBe(value);
  }
}

async function addIngredient(page: Page, foodName: string, amount: string) {
  await page.getByRole('button', { name: /Add ingredient/ }).click();
  await page.getByLabel('Search active foods').fill(foodName);
  await page.getByRole('button', { name: new RegExp(foodName) }).click();
  await page.getByLabel('Total amount').last().fill(amount);
}

test('creates a batch while cooking and logs it to the next days', async ({ app }) => {
  const mince = app.createFood({
    name: 'Beef mince',
    energyMkcalPerBasis: 250_000,
    proteinMgPerBasis: 26_000,
    carbsMgPerBasis: 0,
    fatMgPerBasis: 15_000
  });
  const penne = app.createFood({
    name: 'Penne',
    energyMkcalPerBasis: 350_000,
    proteinMgPerBasis: 12_000,
    carbsMgPerBasis: 70_000,
    fatMgPerBasis: 1_500
  });
  const oil = app.createFood({
    name: 'Olive oil',
    energyMkcalPerBasis: 900_000,
    proteinMgPerBasis: 0,
    carbsMgPerBasis: 0,
    fatMgPerBasis: 100_000
  });
  const { page } = app;
  const firstDay = addDays(diaryDate, 1);
  const secondDay = addDays(diaryDate, 2);

  await page.goto(`/foods?date=${diaryDate}&mealSlot=dinner`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('link', { name: 'Meal shortcuts' }).click();
  await expect(page).toHaveURL(/tab=shortcuts/);
  await page.getByRole('link', { name: /New batch/ }).click();
  await expect(page).toHaveURL(/\/batches\/new/);
  await page.waitForLoadState('networkidle');

  await addIngredient(page, 'Beef mince', '500');
  await addIngredient(page, 'Penne', '300');
  await expect(page.getByRole('status')).toHaveText('Saved');
  await expect(page).toHaveURL(/\/batches\/[^/]+\/edit/);
  await page.getByRole('button', { name: 'Name from foods' }).click();
  await expect(page.getByLabel('Batch name')).toHaveValue('Beef mince and Penne');
  await page.getByLabel('Batch name').fill('Work chili');
  await page.getByRole('radio', { name: '2', exact: true }).locator('..').click();
  await expect(page.getByLabel('Number of portions')).toHaveValue('2');
  await expect(page.getByLabel('Each portion')).toContainText('1150');
  await expect(page.getByRole('radio', { name: /^Hold/ })).toBeChecked();
  await expect(page.getByRole('status')).toHaveText('Saved');
  expect(app.diaryRows()).toHaveLength(0);
  await page.getByRole('radio', { name: 'Add to the next days' }).locator('..').click();
  await expect(page.getByLabel('Starting')).toHaveValue(firstDay);
  await expect(page.getByRole('combobox', { name: 'Meal' })).toHaveValue('lunch');

  await page.getByRole('button', { name: 'Add 2 portions to the diary' }).click();

  const logged = page.getByRole('list', { name: 'Logged portions' });
  await expect(logged.getByRole('listitem')).toHaveCount(2);

  const activeRows = () => app.diaryRows().filter((row) => row.deletedAt === null);
  expect(activeRows()).toHaveLength(4);
  for (const day of [firstDay, secondDay]) {
    const rows = activeRows().filter((row) => row.diaryDate === day);
    expect(rows.map((row) => [row.foodId, row.mealSlot, row.resolvedAmount])).toEqual([
      [mince, 'lunch', 250_000],
      [penne, 'lunch', 150_000]
    ]);
  }

  await page.reload();
  await page.waitForLoadState('networkidle');
  await expect(page.getByLabel('Batch name')).toHaveValue('Work chili');
  await addIngredient(page, 'Olive oil', '20');
  // Leaving straight away waits for the pending save.
  await page.getByRole('link', { name: 'Back to meal shortcuts' }).click();
  await expect(page).toHaveURL(/\/foods/);

  expect(activeRows()).toHaveLength(6);
  expect(activeRows().filter((row) => row.foodId === oil).map((row) => row.resolvedAmount)).toEqual([
    10_000,
    10_000
  ]);

  // Every portion is logged, so the batch is finished even though its days are still ahead.
  await page.goto(`/foods?date=${diaryDate}&mealSlot=dinner&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  const cookedBefore = page.getByRole('list', { name: 'Cooked before' });
  await expect(cookedBefore.getByText('20 Jul')).toBeVisible();
  await expect(cookedBefore.getByRole('link', { name: 'Cook Work chili again' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Work chili/ })).toHaveCount(0);

  await cookedBefore.getByRole('link', { name: 'Edit batch Work chili' }).click();
  await expect(page).toHaveURL(/\/batches\/[^/]+\/edit/);
  await expect(page.getByRole('list', { name: 'Logged portions' }).getByRole('listitem')).toHaveCount(2);
});

test('logs a held batch portion from Search/Add and undoes it', async ({ app }) => {
  const mince = app.createFood({
    name: 'Beef mince',
    energyMkcalPerBasis: 250_000,
    proteinMgPerBasis: 26_000,
    carbsMgPerBasis: 0,
    fatMgPerBasis: 15_000
  });
  const penne = app.createFood({
    name: 'Penne',
    energyMkcalPerBasis: 350_000,
    proteinMgPerBasis: 12_000,
    carbsMgPerBasis: 70_000,
    fatMgPerBasis: 1_500
  });
  app.createBatch({
    name: 'Work chili',
    portionCount: 2,
    items: [
      { foodId: mince, amount: 500_000 },
      { foodId: penne, amount: 300_000 }
    ]
  });
  const { page } = app;

  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('2 of 2 left · 1,150 kcal per portion')).toBeVisible();

  await page.getByRole('button', { name: 'Add a portion of Work chili to lunch' }).click();

  await expect(page).not.toHaveURL(/\/foods/);
  expectSearchParameters(page, { date: diaryDate });
  await expect(page.getByRole('status')).toContainText('Work chili was added to this diary.');
  const appliedDiaryUrl = page.url();
  const lunch = page.locator('section[aria-labelledby="lunch-heading"]');
  await expect(lunch.getByRole('heading', { name: 'Beef mince' })).toBeVisible();
  await expect(lunch.getByRole('heading', { name: 'Penne' })).toBeVisible();

  const rows = app.diaryRows().filter((row) => row.deletedAt === null);
  expect(rows.map((row) => [row.foodId, row.diaryDate, row.mealSlot, row.resolvedAmount])).toEqual([
    [mince, diaryDate, 'lunch', 250_000],
    [penne, diaryDate, 'lunch', 150_000]
  ]);

  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByText('1 of 2 left · 1,150 kcal per portion')).toBeVisible();

  await page.goto(appliedDiaryUrl);
  await expect(page.getByRole('status')).toContainText('Work chili was added to this diary.');
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).click();

  await expect(page.getByRole('status')).toContainText('Work chili was removed from this diary.');
  await expect(lunch.getByRole('heading', { name: 'Beef mince' })).toHaveCount(0);
  const after = app.diaryRows();
  expect(after).toHaveLength(2);
  expect(after.every((row) => row.deletedAt !== null)).toBe(true);
});

test('cooks on a phone: the picker fills the screen and totals come from the last batch', async ({ app }) => {
  const foodNames = ['Beef mince', 'Penne', 'Olive oil', 'Onion', 'Tomatoes'];
  const ids = foodNames.map((name) => app.createFood({ name }));
  app.createBatch({
    name: 'Last chili',
    portionCount: 2,
    items: [{ foodId: ids[0]!, amount: 800_000 }]
  });
  const { page } = app;
  await page.setViewportSize({ width: 390, height: 844 });

  // Eating one portion makes 400 g the latest diary amount.
  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Add a portion of Last chili to lunch' }).click();
  await expect(page).not.toHaveURL(/\/foods/);

  await page.goto(`/batches/new?date=${diaryDate}&mealSlot=lunch`);
  await page.waitForLoadState('networkidle');
  for (const name of foodNames) {
    await page.getByRole('button', { name: /Add ingredient/ }).click();
    const picker = page.getByRole('dialog');
    await expect(page.getByLabel('Search active foods')).toBeFocused();
    expect(await picker.boundingBox()).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    await page.getByLabel('Search active foods').fill(name);
    await expect(picker.getByRole('button', { name: new RegExp(name) })).toBeInViewport();
    await picker.getByRole('button', { name: new RegExp(name) }).click();
    const amount = page.getByLabel('Total amount').last();
    await expect(amount).toBeFocused();
    await expect(amount).toBeInViewport();
    if (name === 'Beef mince') await expect(amount).toHaveValue('800');
    else await page.keyboard.type('250');
  }
  await expect(page.getByRole('status')).toHaveText('Saved');
});

test('retries a save whose response was lost without duplicating the batch', async ({ app }) => {
  app.createFood({ name: 'Beef mince' });
  app.createFood({ name: 'Penne' });
  const { page } = app;
  await page.goto(`/batches/new?date=${diaryDate}&mealSlot=lunch`);
  await page.waitForLoadState('networkidle');

  // The server saves, but the phone never hears back: once for the create, once for an update.
  const loseResponse = async (url: string) => {
    await page.route(url, async (route) => {
      await route.fetch();
      await route.abort();
    }, { times: 1 });
  };
  await loseResponse('**/api/tracker/batches');
  await addIngredient(page, 'Beef mince', '500');
  await expect(page.getByRole('alert')).toContainText("Couldn't save");
  await addIngredient(page, 'Penne', '300');
  await expect(page.getByRole('status')).toHaveText('Saved');

  await loseResponse('**/api/tracker/batches/*');
  await page.getByLabel('Batch name').fill('Chili');
  await expect(page.getByRole('alert')).toContainText("Couldn't save");
  await page.getByRole('button', { name: 'Retry' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved');

  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  await expect(page.getByRole('link', { name: /^Edit batch/ })).toHaveCount(1);
  await expect(page.getByRole('link', { name: 'Edit batch Chili' })).toBeVisible();
});

test('cooking again creates nothing until it is saved, and portions added later follow on', async ({ app }) => {
  const mince = app.createFood({ name: 'Beef mince' });
  app.createBatch({ name: 'Chili', portionCount: 1, items: [{ foodId: mince, amount: 800_000 }] });
  const { page } = app;
  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Add a portion of Chili to lunch' }).click();
  await expect(page).not.toHaveURL(/\/foods/);

  await page.goto(`/foods?date=${diaryDate}&mealSlot=lunch&tab=shortcuts`);
  await page.waitForLoadState('networkidle');
  const cookAgain = page.getByRole('link', { name: 'Cook Chili again' });
  await cookAgain.click();
  await expect(page.getByRole('button', { name: 'Save batch' })).toBeVisible();
  await page.getByRole('link', { name: 'Back to meal shortcuts' }).click();
  await expect(page.getByRole('link', { name: 'Edit batch Chili' })).toHaveCount(1);

  await cookAgain.click();
  await page.getByRole('button', { name: 'Save batch' }).click();
  await expect(page.getByRole('status')).toHaveText('Saved');
  const nextDays = page.getByRole('radio', { name: 'Add to the next days' }).locator('..');
  await nextDays.click();
  await page.getByRole('button', { name: 'Add 1 portion to the diary' }).click();
  await expect(page.getByText('All portions are logged.')).toBeVisible();
  await page.getByLabel('Number of portions').fill('2');
  await nextDays.click();
  await expect(page.getByLabel('Starting')).toHaveValue(addDays(diaryDate, 2));
});
