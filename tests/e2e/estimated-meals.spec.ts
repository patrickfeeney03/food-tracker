import { expect, test } from './fixtures';

const diaryDate = '2026-07-18';

test('estimates a meal, counts it, and corrects the guess', async ({ app }) => {
  const { page } = app;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/foods?date=${diaryDate}&mealSlot=dinner`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Search foods').fill('Burrito');
  await page.getByRole('link', { name: 'Estimate a meal' }).click();

  await expect(page).toHaveURL(/\/diary\/estimate\/new\?/);
  await expect(page.getByLabel('What did you eat?')).toHaveValue('Burrito');
  await page.getByLabel('Calories').fill('900');
  await page.getByLabel('Protein').fill('40');
  await page.getByRole('button', { name: 'Add to diary' }).click();

  await expect(page).toHaveURL(/\/\?date=2026-07-18&updated=1#dinner$/);
  const dinner = page.locator('section[aria-labelledby="dinner-heading"]');
  await expect(dinner.getByText(/Estimate\s*·\s*900 kcal/)).toBeVisible();
  // Goal 2,000 − 900.
  await expect(page.getByText('1,100', { exact: true })).toBeVisible();

  await dinner.getByRole('heading', { name: 'Burrito' }).click();
  await expect(page.getByLabel('Amount')).toHaveCount(0);
  await expect(page.getByLabel('Protein')).toHaveValue('40');
  await page.getByLabel('Calories').fill('1000');
  await page.getByRole('button', { name: 'Save changes' }).click();
  await expect(dinner.getByText(/Estimate\s*·\s*1,000 kcal/)).toBeVisible();
});

test('rescales a weighed estimate, as logged by an AI app', async ({ app }) => {
  const { page, db, userId } = app;
  const entryId = app.createDiaryEntry({ foodId: app.createFood(), diaryDate, mealSlot: 'lunch' });
  db.prepare(`
    UPDATE diary_logs SET food_id = NULL, food_brand = 'Estimate', food_name = 'Lasagne',
      portion_kind = 'unit', portion_label = '1 g', portion_amount = 1000, portion_count_milli = 400000,
      basis_amount = 400000, resolved_amount = 400000, energy_mkcal_per_basis = 600000, energy_mkcal = 600000
    WHERE id = ? AND user_id = ?
  `).run(entryId, userId);

  await page.goto(`/diary/${entryId}/edit`);
  await page.waitForLoadState('networkidle');
  await page.getByLabel('Amount').fill('300');
  await expect(page.getByLabel('Calories')).toHaveValue('450');
  await page.getByRole('button', { name: 'Save changes' }).click();

  const lunch = page.locator('section[aria-labelledby="lunch-heading"]');
  await expect(lunch.getByText(/Estimate\s*·\s*300 g\s*·\s*450 kcal/)).toBeVisible();
});

test('does not log an estimate without calories', async ({ app }) => {
  const { page } = app;
  await page.goto(`/diary/estimate/new?date=${diaryDate}&mealSlot=lunch&name=Pizza`);
  const calories = page.getByLabel('Calories');
  // Bypass the browser's required check to exercise the server action.
  await calories.evaluate((input) => input.removeAttribute('required'));
  await page.getByRole('button', { name: 'Add to diary' }).click();

  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByLabel('What did you eat?')).toHaveValue('Pizza');
  expect(app.diaryRows()).toEqual([]);
});
