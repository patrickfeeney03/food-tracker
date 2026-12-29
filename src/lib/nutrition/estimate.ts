import type { PortionKind } from './constants';

/** Stored where a brand would be, so an estimate is never mistaken for label data. */
export const ESTIMATE_BRAND = 'Estimate';

type EntryOrigin = { foodId?: string | null; foodBrand?: string | null };

/** A one-off diary entry whose nutrition is a guess, logged here or by an AI connector. */
export function isEstimate(entry: EntryOrigin): boolean {
  return (entry.foodId ?? null) === null && entry.foodBrand === ESTIMATE_BRAND;
}

/** Estimates logged in the app are "one of it"; those without a real weight must not show one. */
export function hasMeasuredAmount(entry: EntryOrigin & { portionKind?: PortionKind }): boolean {
  return !(isEstimate(entry) && entry.portionKind === 'serving');
}
