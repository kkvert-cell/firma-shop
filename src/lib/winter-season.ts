// Seasonal decoration only. No changes to products, prices, orders or indexing.
// Kyiv is UTC+02 in winter. Ends automatically at 00:00 on 15 January 2027.
export const WINTER_START_MS = Date.parse("2026-12-01T00:00:00+02:00");
export const WINTER_END_MS = Date.parse("2027-01-15T00:00:00+02:00");
export function winterThemeActive(now: number = Date.now()): boolean {
  return now >= WINTER_START_MS && now < WINTER_END_MS;
}
