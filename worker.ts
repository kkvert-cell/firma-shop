// Точка входа воркера Cloudflare: обычный сайт (OpenNext) + запуск по расписанию.
// ВАЖНО: файл собирает wrangler, а не Next.js (поэтому он исключён из tsconfig).
// @ts-ignore — файл создаётся при сборке (opennextjs-cloudflare build)
import handler from "./.open-next/worker.js";
import { CRON_PROM, runPromRefresh, runScheduled } from "./src/lib/scheduled";
import { pageRule, withPageCache } from "./src/lib/page-cache";
import { legacyRedirect } from "./src/lib/legacy-redirects";
import { requestDbScope } from "./src/lib/request-db-context";

// Идентификатор сборки: файл BUILD_ID лежит среди статических файлов сайта (.open-next/assets/BUILD_ID) и меняется при каждой сборке.
// Он входит в ключ кэша страниц, чтобы после деплоя (или отката) не отдавались копии HTML со ссылками на CSS/JS другой сборки (они дают 404).
// Читаем один раз на запущенный экземпляр воркера, не дольше 2 секунд. Не удалось прочитать → пустая строка → кэш страниц на этот запрос
// отключается (страница берётся из Next.js, как без кэша): лучше медленнее, чем со старыми адресами CSS. Следующий запрос попробует снова.
let buildIdPromise: Promise<string> | null = null;
function buildVersion(request: Request, env: Record<string, unknown>): Promise<string> {
  const assets = env.ASSETS as { fetch(r: Request): Promise<Response> } | undefined;
  if (!assets) return Promise.resolve("");
  const p: Promise<string> = (buildIdPromise ??= (async () => {
    try {
      const res = await Promise.race([
        assets.fetch(new Request(new URL("/BUILD_ID", request.url))),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("timeout")), 2000)),
      ]);
      const text = res.ok ? (await res.text()).trim() : "";
      if (/^[A-Za-z0-9_-]{4,64}$/.test(text)) return text;
    } catch {
      // файл недоступен — см. комментарий выше
    }
    return "";
  })());
  // пустой результат не запоминаем: следующий запрос попробует ещё раз
  void p.then((v) => {
    if (!v && buildIdPromise === p) buildIdPromise = null;
  });
  return p;
}

export default {
  // Кэш публичных страниц перед Next.js (см. src/lib/page-cache.ts); PAGE_CACHE=off отключает его
  async fetch(request: Request, env: Record<string, unknown>, ctx: { waitUntil(p: Promise<unknown>): void }) {
    return requestDbScope.run({}, async () => {
    (globalThis as unknown as { __FIRMA_ENV?: unknown }).__FIRMA_ENV = env; // привязки Cloudflare (Hyperdrive) для src/lib/db.ts
    // Редиректы (www → основной домен, старые ссылки Prom) выполняются до Next.js; база нужна только для старых ссылок Prom
    const path = new URL(request.url).pathname;
    if (/^\/(?:(?:ua|ru)\/)?[pg]\d{5,}/.test(path)) for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
    const moved = await legacyRedirect(request);
    if (moved) return moved;
    const store = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    if (!store) return handler.fetch(request, env, ctx);
    // Номер сборки нужен только публичным страницам из списка кэша; остальные запросы (админка, API, корзина…) его не ждут
    const version = pageRule(path) ? await buildVersion(request, env) : "";
    return withPageCache(request, () => handler.fetch(request, env, ctx), ctx, { cache: store, enabled: env.PAGE_CACHE !== "off" && (version !== "" || !pageRule(path)), version });
    });
  },

  async scheduled(event: { scheduledTime: number; cron?: string }, env: Record<string, unknown>, ctx: { waitUntil(p: Promise<unknown>): void }) {
    return requestDbScope.run({}, () => {
    // Next.js читает настройки из process.env; для запуска по расписанию переносим секреты туда сами
    for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
    (globalThis as unknown as { __FIRMA_ENV?: unknown }).__FIRMA_ENV = env;
    const when = new Date(event.scheduledTime);
    ctx.waitUntil(event.cron === CRON_PROM ? runPromRefresh(when) : runScheduled(when));
    });
  },
};

// Служебные классы OpenNext (нужны, только если подключён расширенный кэш; без них ничего не меняется)
// @ts-ignore
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
