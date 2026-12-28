import { page } from 'vitest/browser';
import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import NutritionGoalForm from './NutritionGoalForm.svelte';

const values = {
  effectiveFrom: '2026-07-18',
  targetEnergyKcal: '2900',
  targetProteinG: '200',
  targetCarbsG: '323',
  targetFatG: '90'
};

describe('NutritionGoalForm', () => {
  it('renders the shared effective-date and nutrition fields', async () => {
    render(NutritionGoalForm, {
      values,
      submitLabel: 'Save targets'
    });

    await expect.element(page.getByLabelText('Effective date')).toHaveValue('2026-07-18');
    await expect.element(page.getByLabelText('Effective date')).not.toHaveAttribute('max');
    await expect.element(page.getByLabelText('Calories')).toHaveValue(2900);
    await expect.element(page.getByLabelText('Calories')).toHaveAttribute('max', '10000');
    await expect.element(page.getByLabelText('Protein')).toHaveAttribute('max', '725');
    await expect.element(page.getByLabelText('Protein')).toHaveValue(200);
    await expect.element(page.getByLabelText('Carbohydrates')).toHaveValue(323);
    await expect.element(page.getByLabelText('Fat')).toHaveValue(90);
    await expect.element(page.getByRole('button', { name: 'Save targets' })).toBeInTheDocument();
  });

  it('renders shared field and form errors', async () => {
    render(NutritionGoalForm, {
      values,
      submitLabel: 'Confirm goals',
      errors: {
        form: ['Targets could not be saved'],
        targetProteinG: ['Must be a non-negative decimal']
      }
    });

    await expect.element(page.getByText('Targets could not be saved')).toBeInTheDocument();
    await expect.element(page.getByText('Must be a non-negative decimal')).toBeInTheDocument();
    await expect.element(page.getByLabelText('Protein')).toHaveAttribute('aria-invalid', 'true');
  });

  it('only constrains the effective date when a maximum is provided', async () => {
    render(NutritionGoalForm, {
      values,
      submitLabel: 'Confirm goals',
      maxEffectiveDate: '2026-07-18'
    });

    await expect.element(page.getByLabelText('Effective date')).toHaveAttribute(
      'max',
      '2026-07-18'
    );
  });

  it('moves the macros with the calories, whatever is typed on the way', async () => {
    render(NutritionGoalForm, { values, submitLabel: 'Save targets' });

    await page.getByLabelText('Calories').fill('2');
    await page.getByLabelText('Calories').fill('');
    await page.getByLabelText('Calories').fill('1450');

    await expect.element(page.getByLabelText('Protein')).toHaveValue(100);
    await expect.element(page.getByLabelText('Carbohydrates')).toHaveValue(161);
    await expect.element(page.getByLabelText('Fat')).toHaveValue(45);
  });

  it('keeps the calories when macros are edited one after the other', async () => {
    render(NutritionGoalForm, { values, submitLabel: 'Save targets' });

    await page.getByLabelText('Protein').fill('180');
    await page.getByLabelText('Fat').fill('100');

    await expect.element(page.getByLabelText('Calories')).toHaveValue(2900);
    await expect.element(page.getByLabelText('Protein')).toHaveValue(180);
    await expect.element(page.getByLabelText('Carbohydrates')).toHaveValue(320);
    await expect.element(page.getByTestId('targetCarbsG-percent')).toHaveTextContent('44%');
  });

  it('rejects a macro that does not fit, and clears the error once calories allow it', async () => {
    render(NutritionGoalForm, { values, submitLabel: 'Save targets' });

    await page.getByLabelText('Protein').fill('800');
    await expect.element(page.getByText('Must be at most 725 g.')).toBeInTheDocument();
    await page.getByLabelText('Calories').fill('4000');
    await expect.element(page.getByLabelText('Protein')).not.toHaveAttribute('aria-invalid');
  });

  it('scales a saved goal that does not add up and says so', async () => {
    render(NutritionGoalForm, {
      values: { ...values, targetCarbsG: '100' },
      submitLabel: 'Save targets'
    });

    await expect.element(page.getByText(/added up to 2010 kcal/)).toBeInTheDocument();
    await expect.element(page.getByLabelText('Protein')).toHaveValue(289);
  });
});
