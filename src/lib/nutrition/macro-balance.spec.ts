import { describe, expect, it } from 'vitest';
import {
  defaultEnergyTargets,
  editEnergyTarget,
  macroPercentages,
  macrosMatchEnergy,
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

  it('shows whole percentages that total 100', () => {
    expect(macroPercentages(start)).toEqual({ targetProteinG: 30, targetCarbsG: 40, targetFatG: 30 });
    const thirds = Object.values(macroPercentages(targets('108', '9', '9', '4')));
    expect(thirds.reduce((sum, percent) => sum + percent)).toBe(100);
    expect(macroPercentages(targets('0', '0', '0', '0')))
      .toEqual({ targetProteinG: 0, targetCarbsG: 0, targetFatG: 0 });
  });
});
