import { expect, test } from './fixtures';

test('keeps macros in sync with calories and saves them', async ({ app }) => {
  const { page, db, userId } = app;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/settings/goals');
  await page.waitForLoadState('networkidle');

  // The seeded 2000 kcal goal has macros worth 2230 kcal.
  await expect(page.getByText(/added up to 2230 kcal/)).toBeVisible();

  await page.getByLabel('Calories').fill('2500');
  await expect(page.getByLabel('Protein')).toHaveValue('169');
  await page.getByLabel('Protein').fill('180');
  await expect(page.getByLabel('Calories')).toHaveValue('2500');
  await page.getByRole('button', { name: 'Save targets' }).click();
  await expect(page).toHaveURL(/\/settings\?targets=saved/);

  const goal = db.prepare(`
    SELECT target_energy_mkcal AS energy, target_protein_mg AS protein,
      target_carbs_mg AS carbs, target_fat_mg AS fat
    FROM nutrition_goals WHERE user_id = ? ORDER BY effective_from DESC
  `).get(userId) as { energy: number; protein: number; carbs: number; fat: number };
  expect(goal.energy).toBe(2_500_000);
  expect(goal.protein).toBe(180_000);
  expect(Math.abs(goal.protein * 4 + goal.carbs * 4 + goal.fat * 9 - goal.energy))
    .toBeLessThanOrEqual(5_000);
});

for (const { path, button, hasGoal } of [
  { path: '/settings/goals', button: 'Save targets', hasGoal: true },
  { path: '/goals/setup', button: 'Confirm goals', hasGoal: false }
]) {
  test(`${path} refuses unbalanced macros without JavaScript, then saves the scaled ones`, async ({
    app, browser, baseURL
  }) => {
    const { db } = app;
    const userId = hasGoal ? app.userId : app.createUser();
    if (!hasGoal) await app.signInAs(userId);
    const goals = () => db.prepare(
      `SELECT target_protein_mg * 4 + target_carbs_mg * 4 + target_fat_mg * 9 - target_energy_mkcal
       AS difference FROM nutrition_goals WHERE user_id = ? AND effective_from > '2000-01-01'`
    ).all(userId) as { difference: number }[];

    const context = await browser.newContext({
      baseURL,
      javaScriptEnabled: false,
      storageState: await app.page.context().storageState()
    });
    try {
      const page = await context.newPage();
      await page.goto(path);
      await page.getByLabel('Calories').fill('1500');
      await page.getByRole('button', { name: button }).click();
      await expect(page.getByText(/did not add up to your calories/)).toBeVisible();
      expect(goals()).toEqual([]);

      await page.getByRole('button', { name: button }).click();
      await expect(page).not.toHaveURL(new RegExp(path));
      expect(goals()).toHaveLength(1);
      expect(Math.abs(goals()[0].difference)).toBeLessThanOrEqual(5_000);
    } finally {
      await context.close();
    }
  });
}
