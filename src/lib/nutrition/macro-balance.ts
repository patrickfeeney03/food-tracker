export const macroFields = [
  { name: 'targetProteinG', kcalPerG: 4 },
  { name: 'targetCarbsG', kcalPerG: 4 },
  { name: 'targetFatG', kcalPerG: 9 }
] as const;

export type MacroFieldName = (typeof macroFields)[number]['name'];
export type EnergyTargets = Record<'targetEnergyKcal' | MacroFieldName, string>;

/** Starting point when the user has no goal yet. */
export const defaultEnergyTargets: EnergyTargets = {
  targetEnergyKcal: '2900',
  targetProteinG: '200',
  targetCarbsG: '323',
  targetFatG: '90'
};

// Grams are whole numbers, so the macros can miss the calories by up to half a gram of fat.
const ROUNDING_TOLERANCE_KCAL = 5;

const kcalPerG = Object.fromEntries(
  macroFields.map(({ name, kcalPerG }) => [name, kcalPerG])
) as Record<MacroFieldName, number>;

/** Who gives way, in order, when one macro is edited and the calories stay put. */
const absorbers: Record<MacroFieldName, readonly [MacroFieldName, MacroFieldName]> = {
  targetProteinG: ['targetCarbsG', 'targetFatG'],
  targetFatG: ['targetCarbsG', 'targetProteinG'],
  targetCarbsG: ['targetFatG', 'targetProteinG']
};

function parse(value: string): number | null {
  const number = value.trim() === '' ? NaN : Number(value);
  return Number.isFinite(number) && number >= 0 ? number : null;
}

function macroKcal(targets: EnergyTargets, name: MacroFieldName): number {
  return (parse(targets[name]) ?? 0) * kcalPerG[name];
}

function toGrams(kcal: number, name: MacroFieldName): string {
  return String(Math.round(Math.max(0, kcal) / kcalPerG[name]));
}

export function totalMacroKcal(targets: EnergyTargets): number {
  return macroFields.reduce((total, { name }) => total + macroKcal(targets, name), 0);
}

export function macrosMatchEnergy(targets: EnergyTargets): boolean {
  const energy = parse(targets.targetEnergyKcal);
  return energy !== null
    && Math.abs(totalMacroKcal(targets) - energy) <= ROUNDING_TOLERANCE_KCAL;
}

/** The most grams of a macro that fit in the calorie target. */
export function maxMacroGrams(targets: EnergyTargets, name: MacroFieldName): number {
  return Math.ceil((parse(targets.targetEnergyKcal) ?? 0) / kcalPerG[name]);
}

/** Scales the macros to the calorie target, keeping their proportions. */
export function scaleMacrosToEnergy(targets: EnergyTargets): EnergyTargets {
  const energy = parse(targets.targetEnergyKcal);
  if (energy === null) return targets;

  const source = totalMacroKcal(targets) > 0 ? targets : defaultEnergyTargets;
  const scale = energy / totalMacroKcal(source);
  const result = { ...targets };
  for (const { name } of macroFields) {
    result[name] = toGrams(macroKcal(source, name) * scale, name);
  }

  // One 4 kcal/g macro takes the rounding remainder, so the total stays as close as possible.
  const remainder = (['targetCarbsG', 'targetProteinG'] as const)
    .find((name) => macroKcal(source, name) > 0);
  if (remainder !== undefined) {
    const others = totalMacroKcal(result) - macroKcal(result, remainder);
    result[remainder] = toGrams(energy - others, remainder);
  }
  return result;
}

/**
 * Applies one edit and moves the other values so the macros still add up to the calories.
 * An unfinished value (such as an empty field) moves nothing.
 */
export function editEnergyTarget(
  targets: EnergyTargets,
  name: keyof EnergyTargets,
  value: string
): EnergyTargets {
  const edited = { ...targets, [name]: value };
  if (parse(value) === null) return edited;
  if (name === 'targetEnergyKcal') return scaleMacrosToEnergy(edited);

  const energy = parse(targets.targetEnergyKcal);
  if (energy === null) return edited;

  const [first, second] = absorbers[name];
  const left = energy - macroKcal(edited, name);
  const forFirst = left - macroKcal(edited, second);
  edited[first] = toGrams(forFirst, first);
  if (forFirst < 0) edited[second] = toGrams(left, second);
  return edited;
}

/** Whole percentages of the macro calories that always total 100 (or are all 0). */
export function macroPercentages(targets: EnergyTargets): Record<MacroFieldName, number> {
  const total = totalMacroKcal(targets);
  const shares = macroFields.map(({ name }) => {
    const exact = total === 0 ? 0 : (macroKcal(targets, name) / total) * 100;
    return { name, percent: Math.floor(exact), rest: exact % 1 };
  });
  let missing = total === 0 ? 0 : 100 - shares.reduce((sum, { percent }) => sum + percent, 0);
  for (const share of [...shares].sort((a, b) => b.rest - a.rest)) {
    if (missing-- > 0) share.percent += 1;
  }
  return Object.fromEntries(
    shares.map(({ name, percent }) => [name, percent])
  ) as Record<MacroFieldName, number>;
}
