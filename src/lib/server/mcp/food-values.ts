import type { AmountUnit } from '$lib/nutrition/constants';
import { formatStoredValue } from '$lib/nutrition/math';
import type { AdditionalNutrition, DiaryLog, Food, NutritionGoal } from '$lib/server/db/schema';
import type { CoreNutrition } from '$lib/server/nutrition/diary-summary';
import { hasMeasuredAmount, isEstimate } from '$lib/nutrition/estimate';

/**
 * AI clients speak plain numbers in kcal, g, ml and mg. The app's inputs are decimal strings and
 * its storage is integers (NUTRITION_MATH.md); everything crosses that boundary here.
 */

/** Labels here print salt; the app stores sodium (salt = sodium × 2.5). */
const SODIUM_MG_PER_SALT_G = 400;

export interface FoodArguments {
  name?: string;
  brand?: string | null;
  barcode?: string | null;
  unit?: 'g' | 'ml';
  nutrition_per?: number;
  serving_size?: number | null;
  container_size?: number | null;
  kcal?: number;
  protein_g?: number;
  carbs_g?: number;
  fat_g?: number;
  saturated_fat_g?: number | null;
  sugar_g?: number | null;
  fibre_g?: number | null;
  sodium_mg?: number | null;
  salt_g?: number | null;
  potassium_mg?: number | null;
  notes?: string | null;
}

/** Null clears a field, which the app's inputs spell as an empty string. */
function orEmpty<T>(value: T | null | undefined, format: (value: T) => string): string | undefined {
  if (value === undefined) return undefined;
  return value === null ? '' : format(value);
}

export const decimal = (value: number) => value.toFixed(3);
const whole = (value: number) => value.toFixed(0);
const same = (value: string) => value;

/** Only the given fields, in the shape `createFoodSchema` and `editFoodSchema` read. */
export function toFoodInput(food: FoodArguments): Record<string, string> {
  const input = {
    name: food.name,
    brand: orEmpty(food.brand, same),
    barcode: orEmpty(food.barcode, same),
    amountUnit: food.unit && (food.unit === 'g' ? 'mg' : 'ul'),
    basisAmount: orEmpty(food.nutrition_per, decimal),
    servingAmount: orEmpty(food.serving_size, decimal),
    containerAmount: orEmpty(food.container_size, decimal),
    energyKcal: orEmpty(food.kcal, decimal),
    proteinG: orEmpty(food.protein_g, decimal),
    carbsG: orEmpty(food.carbs_g, decimal),
    fatG: orEmpty(food.fat_g, decimal),
    saturatedFatG: orEmpty(food.saturated_fat_g, decimal),
    sugarG: orEmpty(food.sugar_g, decimal),
    fibreG: orEmpty(food.fibre_g, decimal),
    sodiumMg: orEmpty(food.sodium_mg, whole) ??
      orEmpty(food.salt_g, (salt) => whole(salt * SODIUM_MG_PER_SALT_G)),
    potassiumMg: orEmpty(food.potassium_mg, whole),
    notes: orEmpty(food.notes, same)
  };
  return Object.fromEntries(
    Object.entries(input).filter((entry): entry is [string, string] => entry[1] !== undefined)
  );
}

/** Stored thousandths (mkcal, mg, ul) to a readable number. */
export function readable(stored: number, fractionalDigits = 1): number {
  return Number(formatStoredValue(BigInt(stored), fractionalDigits));
}

function optional(stored: number | null | undefined, fractionalDigits?: number): number | undefined {
  return stored == null ? undefined : readable(stored, fractionalDigits);
}

const unitName = (unit: AmountUnit) => unit === 'mg' ? 'g' : 'ml';

export function describeNutrition(value: CoreNutrition) {
  return {
    kcal: readable(value.energyMkcal, 0),
    protein_g: readable(value.proteinMg),
    carbs_g: readable(value.carbsMg),
    fat_g: readable(value.fatMg)
  };
}

function describeAdditional(value: AdditionalNutrition | null | undefined) {
  return {
    saturated_fat_g: optional(value?.saturatedFatMg),
    sugar_g: optional(value?.sugarMg),
    fibre_g: optional(value?.fibreMg),
    sodium_mg: value?.sodiumMg,
    potassium_mg: value?.potassiumMg
  };
}

type FoodSummary = Pick<
  Food,
  | 'id' | 'name' | 'brand' | 'barcode' | 'amountUnit' | 'basisAmount' | 'servingAmount'
  | 'containerAmount' | 'energyMkcalPerBasis' | 'proteinMgPerBasis' | 'carbsMgPerBasis' | 'fatMgPerBasis'
> & Partial<Pick<Food, 'additionalNutritionJson' | 'notes'>> & {
  latestUse?: { resolvedAmount: number; amountUnit: AmountUnit } | null;
};

/** Field names match the create and update tools, so what is read can be sent back. */
export function describeFood(food: FoodSummary) {
  return {
    food_id: food.id,
    name: food.name,
    brand: food.brand ?? undefined,
    barcode: food.barcode ?? undefined,
    unit: unitName(food.amountUnit),
    nutrition_per: readable(food.basisAmount, 3),
    kcal: readable(food.energyMkcalPerBasis, 3),
    protein_g: readable(food.proteinMgPerBasis, 3),
    carbs_g: readable(food.carbsMgPerBasis, 3),
    fat_g: readable(food.fatMgPerBasis, 3),
    ...describeAdditional(food.additionalNutritionJson),
    serving_size: optional(food.servingAmount, 3),
    container_size: optional(food.containerAmount, 3),
    last_logged_amount: food.latestUse
      ? `${readable(food.latestUse.resolvedAmount, 3)} ${unitName(food.latestUse.amountUnit)}`
      : undefined,
    notes: food.notes ?? undefined
  };
}

export function describeEntry(entry: DiaryLog) {
  const base = {
    entry_id: entry.id,
    date: entry.diaryDate,
    meal: entry.mealSlot,
    name: entry.foodName
  };
  if (entry.untracked) return { ...base, untracked: true };
  return {
    ...base,
    brand: entry.foodBrand ?? undefined,
    food_id: entry.foodId ?? undefined,
    estimated: isEstimate(entry) || undefined,
    amount: hasMeasuredAmount(entry)
      ? `${readable(entry.resolvedAmount, 3)} ${unitName(entry.amountUnit)}`
      : undefined,
    ...describeNutrition(entry),
    ...describeAdditional(entry.additionalNutritionTotalJson)
  };
}

export function describeGoal(goal: NutritionGoal) {
  return {
    effective_from: goal.effectiveFrom,
    ...describeNutrition({
      energyMkcal: goal.targetEnergyMkcal,
      proteinMg: goal.targetProteinMg,
      carbsMg: goal.targetCarbsMg,
      fatMg: goal.targetFatMg
    })
  };
}
