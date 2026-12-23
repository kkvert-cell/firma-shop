// Остатки из KeyCRM -> наша база. KeyCRM — главный источник правды по складу.
// Товары сопоставляются по артикулу: Product.vendorCode = sku в KeyCRM.
// Доступно к продаже = quantity - reserve (резерв — уже оформленные, но не отгруженные заказы).

import type { Run } from "./catalog";
import { keycrmGet } from "./keycrm";
import { withLock } from "./task-lock";
import { getState, setStates } from "./sync-state";
import { advanceStockHealth, parseStockHealth, STOCK_HEALTH_KEY, stockAlertDue } from "./keycrm-stock-health";
import { notifyOwner } from "./notify";

type StockRow = { sku: string; quantity: number; reserve: number };

export type ChunkResult = {
  fromPage: number;
  pagesDone: number;
  totalPages: number;
  nextPage: number | null; // null — прошли весь список
  offersSeen: number; // позиций получено из KeyCRM
  matched: number; // из них нашлось товаров на сайте
  changed: number; // у скольких товаров остаток реально изменился
  error: string | null;
  busy?: boolean; // другий запуск не стартував: синхронізація вже виконується
};

export const STOCK_PAUSE_MS = 3200; // KeyCRM recommends at least 3 seconds between requests.
export const STOCK_PAGES_PER_RUN = 15;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

export async function applyStocks(run: Run, rows: StockRow[], runTs: string) {
  const res = await run(
    `WITH x AS (
       SELECT sku, sum(quantity) AS q, sum(reserve) AS r
       FROM jsonb_to_recordset($1::jsonb) AS t(sku text, quantity numeric, reserve numeric)
       GROUP BY sku),
     m AS (
       SELECT p.id, GREATEST(x.q - x.r, 0)::int AS qty, (x.q - x.r) > 0 AS avail
       FROM "Product" p JOIN x ON p."vendorCode" = x.sku),
     u AS (
       UPDATE "Product" p
       SET "stockQty" = m.qty, "isAvailable" = m.avail, "stockSyncedAt" = $2::timestamp, "updatedAt" = now()
       FROM m
       WHERE p.id = m.id
         AND (p."stockSyncedAt" IS NULL OR p."stockQty" <> m.qty OR p."isAvailable" <> m.avail)
       RETURNING p.id)
     SELECT (SELECT count(*) FROM m)::int AS matched, (SELECT count(*) FROM u)::int AS changed`,
    [JSON.stringify(rows), runTs]
  );
  return { matched: Number(res[0]?.matched ?? 0), changed: Number(res[0]?.changed ?? 0) };
}

// Обрабатывает не больше maxPages страниц KeyCRM за раз (лимит запросов на один запуск воркера).
// Один запуск за раз: cron і ручна синхронізація з адмінки не перетинаються (замок зі строком 10 хв)
export async function syncStockChunk(
  run: Run,
  opts: { startPage: number; maxPages: number; runTs: string; pauseMs?: number }
): Promise<ChunkResult> {
  const l = await withLock(run, "stock", 10 * 60_000, () => syncStockChunkUnlocked(run, opts));
  if (l.ran) return l.value;
  return { fromPage: opts.startPage, pagesDone: 0, totalPages: opts.startPage, nextPage: opts.startPage, offersSeen: 0, matched: 0, changed: 0, error: null, busy: true };
}

async function syncStockChunkUnlocked(
  run: Run,
  opts: { startPage: number; maxPages: number; runTs: string; pauseMs?: number }
): Promise<ChunkResult> {
  const rows: StockRow[] = [];
  let page = opts.startPage;
  let totalPages = opts.startPage;
  let pagesDone = 0;
  let error: string | null = null;

  while (pagesDone < opts.maxPages && page <= totalPages) {
    let r;
    try { r = await keycrmGet("/offers/stocks", { limit: 50, page }); }
    catch { error = "Не вдалося отримати відповідь KeyCRM (мережа або таймаут)"; break; }
    if (r.status === 429) {
      error = "KeyCRM просить трохи зачекати (429) — продовжимо з цього місця наступного разу";
      break;
    }
    if (!r.ok) {
      error = `KeyCRM відповів помилкою ${r.status}`;
      break;
    }
    const body = r.body as { data?: unknown; last_page?: number } | null;
    if (!body || !Array.isArray(body.data)) {
      error = "Несподівана відповідь KeyCRM";
      break;
    }
    const last = Number(body.last_page);
    if (!Number.isSafeInteger(last) || last < 1 || page > last || (body.data.length === 0 && page < last)) {
      error = "Некоректна сторінка або пагінація KeyCRM"; break;
    }
    totalPages = last;
    const pageRows: StockRow[] = [];
    const number = (v: unknown) => (typeof v === "number" || (typeof v === "string" && v.trim() !== "")) ? Number(v) : NaN;
    for (const o of body.data as Record<string, unknown>[]) {
      if (!o || typeof o !== "object") { error = "Некоректний рядок залишків KeyCRM"; break; }
      const sku = o.sku == null ? "" : String(o.sku).trim();
      if (!sku) continue;
      const quantity = number(o.quantity), reserve = number(o.reserve);
      if (!Number.isFinite(quantity) || !Number.isFinite(reserve) || reserve < 0) {
        error = "Некоректне значення залишку KeyCRM"; break;
      }
      pageRows.push({ sku, quantity, reserve });
    }
    if (error) break;
    rows.push(...pageRows);
    pagesDone++;
    page++;
    if (page <= totalPages && pagesDone < opts.maxPages) await sleep(opts.pauseMs ?? STOCK_PAUSE_MS);
  }

  const applied = rows.length ? await applyStocks(run, rows, opts.runTs) : { matched: 0, changed: 0 };
  const finished = !error && page > totalPages;
  return {
    fromPage: opts.startPage,
    pagesDone,
    totalPages,
    nextPage: finished ? null : page,
    offersSeen: rows.length,
    ...applied,
    error,
  };
}

// Cursor and status are committed while holding the same lock as manual sync.
export async function runAutomaticStockSync(run: Run, maxPages: number, now: Date) {
  const at = now.toISOString();
  const runTs = at.replace("T", " ").slice(0, 19);
  return withLock(run, "stock", 10 * 60_000, async () => {
    const state = parseStockHealth(await getState(run, STOCK_HEALTH_KEY));
    let result: ChunkResult;
    try {
      result = await syncStockChunkUnlocked(run, { startPage: state.page, maxPages, runTs });
    } catch {
      result = { fromPage: state.page, pagesDone: 0, totalPages: state.totalPages ?? state.page, nextPage: state.page,
        offersSeen: 0, matched: 0, changed: 0, error: "Не вдалося записати залишки або прочитати дані" };
    }
    const health = advanceStockHealth(state, result, at);
    const entries = { [STOCK_HEALTH_KEY]: JSON.stringify(health), keycrm_page: String(health.page), keycrm_last_run: runTs };
    await setStates(run, entries);
    if (stockAlertDue(health, at)) {
      const sent = await notifyOwner(`⚠️ Firma SHOP: синхронізація залишків KeyCRM, невдалих спроб поспіль: ${health.failures}. Сторінка: ${result.fromPage}. ${health.error ?? ""}`);
      if (sent) await setStates(run, { [STOCK_HEALTH_KEY]: JSON.stringify({...health, lastAlert: at}) });
    }
    return result;
  });
}

export async function getStockStats(run: Run) {
  const [counts, unmatched] = await Promise.all([
    run(`SELECT count(*)::int AS total, count("vendorCode")::int AS with_code, count("stockSyncedAt")::int AS synced FROM "Product"`),
    run(
      `SELECT name, "vendorCode" FROM "Product"
       WHERE "vendorCode" IS NOT NULL AND "stockSyncedAt" IS NULL ORDER BY name LIMIT 10`
    ),
  ]);
  return {
    total: Number(counts[0]?.total ?? 0),
    withCode: Number(counts[0]?.with_code ?? 0),
    synced: Number(counts[0]?.synced ?? 0),
    unmatchedSamples: unmatched.map((r) => ({ name: String(r.name), code: String(r.vendorCode) })),
  };
}
