import { describe, expect, it } from 'vitest';
import {
  defaultEnergyTargets,
  editEnergyTarget,
  macroPercentages,
  macrosMatchEnergy,
  maxMacroGrams,
  scaleMacrosToEnergy,
  type EnergyTargets
} from './macro-balance';

const targets = (kcal: string, protein: string, carbs: string, fat: string): EnergyTargets => ({
  targetEnergyKcal: kcal,
  targetProteinG: protein,
  targetCarbsG: carbs,
  targetFatG: fat
});
const start = targets('2000', '150', '200', '67');

describe('macro balance', () => {
  it('starts from defaults that add up', () => {
    expect(macrosMatchEnergy(defaultEnergyTargets)).toBe(true);
  });

  it('scales every macro when the calories change', () => {
    expect(editEnergyTarget(start, 'targetEnergyKcal', '3000'))
      .toEqual(targets('3000', '225', '300', '100'));
    expect(editEnergyTarget(start, 'targetEnergyKcal', '1000'))
      .toEqual(targets('1000', '75', '101', '33'));
  });

  it('keeps the calories and lets carbs absorb protein and fat edits', () => {
    expect(editEnergyTarget(start, 'targetProteinG', '180'))
      .toEqual(targets('2000', '180', '169', '67'));
    expect(editEnergyTarget(start, 'targetFatG', '50'))
      .toEqual(targets('2000', '150', '238', '50'));
  });

  it('lets fat absorb carb edits', () => {
    expect(editEnergyTarget(start, 'targetCarbsG', '245'))
      .toEqual(targets('2000', '150', '245', '47'));
  });

  it('takes from the third macro once the first is used up', () => {
    expect(editEnergyTarget(start, 'targetProteinG', '400'))
      .toEqual(targets('2000', '400', '0', '44'));
  });

  it('moves nothing while a value is unfinished', () => {
    expect(editEnergyTarget(start, 'targetEnergyKcal', '')).toEqual({ ...start, targetEnergyKcal: '' });
    expect(editEnergyTarget(start, 'targetProteinG', '')).toEqual({ ...start, targetProteinG: '' });
  });

  it('keeps a macro at zero and recovers when all are zero', () => {
    expect(scaleMacrosToEnergy(targets('2000', '100', '0', '150')).targetCarbsG).toBe('0');
    expect(macrosMatchEnergy(scaleMacrosToEnergy(targets('2000', '0', '0', '0')))).toBe(true);
  });

  it('stays in sync for any calorie target or fitting macro', () => {
    const outOfSync: unknown[] = [];
    for (let kcal = 0; kcal <= 10_000; kcal += 37) {
      const scaled = editEnergyTarget(start, 'targetEnergyKcal', String(kcal));
      const results = [scaled];
      for (const [name, perG] of [['targetProteinG', 4], ['targetCarbsG', 4], ['targetFatG', 9]] as const) {
        for (const share of [0, 0.3, 0.77, 1]) {
          results.push(editEnergyTarget(scaled, name, String(Math.floor((kcal * share) / perG))));
        }
      }
      outOfSync.push(...results.filter((result) => !macrosMatchEnergy(result)));
    }
    expect(outOfSync).toEqual([]);
  });

  it('accepts no macro that would break the balance on its own', () => {
    expect(maxMacroGrams(start, 'targetFatG')).toBe(222);
    const outOfSync: unknown[] = [];
    for (let kcal = 0; kcal <= 10_000; kcal += 1) {
      const current = { ...start, targetEnergyKcal: String(kcal) };
      for (const name of ['targetProteinG', 'targetCarbsG', 'targetFatG'] as const) {
        const edited = editEnergyTarget(current, name, String(maxMacroGrams(current, name)));
        if (!macrosMatchEnergy(edited)) outOfSync.push(edited);
      }
    }
    expect(outOfSync).toEqual([]);
  });

  it('scales any mix of macros into balance and within the maximums', () => {
    const wrong: unknown[] = [];
    const grams = [0, 0.5, 1, 7, 60, 150, 333];
    for (const protein of grams) for (const carbs of grams) for (const fat of grams) {
      for (let kcal = 0; kcal <= 4_000; kcal += 61) {
        const scaled = scaleMacrosToEnergy(
          targets(String(kcal), String(protein), String(carbs), String(fat))
        );
        const fits = (['targetProteinG', 'targetCarbsG', 'targetFatG'] as const)
          .every((name) => Number(scaled[name]) <= maxMacroGrams(scaled, name));
        if (!fits || !macrosMatchEnergy(scaled)) wrong.push({ protein, carbs, fat, scaled });
      }
    }
    expect(wrong.length, JSON.stringify(wrong[0])).toBe(0);
  });

  it('shows whole percentages that total 100', () => {
    expect(macroPercentages(start)).toEqual({ targetProteinG: 30, targetCarbsG: 40, targetFatG: 30 });
    const thirds = Object.values(macroPercentages(targets('108', '9', '9', '4')));
    expect(thirds.reduce((sum, percent) => sum + percent)).toBe(100);
    expect(macroPercentages(targets('0', '0', '0', '0')))
      .toEqual({ targetProteinG: 0, targetCarbsG: 0, targetFatG: 0 });
  });
});
