// Persistent health for the automatic stock cycle. No schema changes: SyncState stores JSON.
export const STOCK_HEALTH_KEY = "keycrm_stock_health";
export type StockHealth = {
  page: number; totalPages: number | null; lastAttempt: string | null;
  lastSuccess: string | null; lastDone: string | null; failures: number;
  stalled: number; error: string | null; cycleMatched: number; cycleOffers: number;
  lastCycleMatched: number | null; lastCycleOffers: number | null;
  lastAlert: string | null;
};
export const freshStockHealth = (): StockHealth => ({
  page: 1, totalPages: null, lastAttempt: null, lastSuccess: null, lastDone: null,
  failures: 0, stalled: 0, error: null, cycleMatched: 0, cycleOffers: 0,
  lastCycleMatched: null, lastCycleOffers: null, lastAlert: null,
});
export function parseStockHealth(raw: string | null | undefined): StockHealth {
  try {
    if (!raw) return freshStockHealth();
    const v = JSON.parse(raw);
    if (!v || !Number.isSafeInteger(v.page) || v.page < 1) return freshStockHealth();
    return {...freshStockHealth(), ...v};
  } catch { return freshStockHealth(); }
}
type Outcome = { nextPage: number | null; totalPages: number; pagesDone: number; matched: number; offersSeen: number; error: string | null };
export function advanceStockHealth(s: StockHealth, r: Outcome, at: string): StockHealth {
  const cycleMatched = s.cycleMatched + r.matched;
  const cycleOffers = s.cycleOffers + r.offersSeen;
  const done = r.nextPage === null && !r.error;
  const error = r.error ?? (done && cycleMatched === 0 ? "За повне коло не знайдено жодного відповідного артикулу" : null);
  const stalled = error && r.pagesDone === 0 ? s.stalled + 1 : 0;
  // After three attempts without progress, restart the scan rather than staying
  // indefinitely at a stale page. Do not reset for auth or rate limit failures.
  const reset = stalled >= 3 && !/\b(401|403|429)\b/.test(error ?? "");
  return {
    ...s, page: reset || done ? 1 : (r.nextPage ?? s.page), totalPages: r.totalPages,
    lastAttempt: at, lastSuccess: !error && r.pagesDone > 0 ? at : s.lastSuccess,
    lastDone: done && !error ? at : s.lastDone,
    failures: error ? s.failures + 1 : 0, stalled: reset ? 0 : stalled, error,
    cycleMatched: done || reset ? 0 : cycleMatched, cycleOffers: done || reset ? 0 : cycleOffers,
    lastCycleMatched: done ? cycleMatched : s.lastCycleMatched,
    lastCycleOffers: done ? cycleOffers : s.lastCycleOffers,
  };
}
export function stockAlertDue(s: StockHealth, at: string): boolean {
  return s.failures >= 3 && (!s.lastAlert || Date.parse(at) - Date.parse(s.lastAlert) >= 24 * 3600_000);
}
