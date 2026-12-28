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
