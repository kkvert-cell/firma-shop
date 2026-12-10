// Точка входа воркера Cloudflare: обычный сайт (OpenNext) + запуск по расписанию.
// ВАЖНО: файл собирает wrangler, а не Next.js (поэтому он исключён из tsconfig).
// @ts-ignore — файл создаётся при сборке (opennextjs-cloudflare build)
import handler from "./.open-next/worker.js";
import { CRON_PROM, runPromRefresh, runScheduled } from "./src/lib/scheduled";
import { pageRule, withPageCache } from "./src/lib/page-cache";
import { legacyRedirect } from "./src/lib/legacy-redirects";
import { PREVIEW_BUILD_COMMIT } from "./src/lib/preview-commit.generated";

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

// Worker Previews use an isolated staging database and MUST NOT create real orders,
// send notifications, sync with marketplaces, or expose admin/customer information.
// FIRMA_PREVIEW comes only from Cloudflare preview vars (never from a request header).
function previewAllowed(request: Request): boolean {
  const path = new URL(request.url).pathname;
  if (/^\/(admin|account|order)(\/|$)/.test(path)) return false;
  if (path === "/google-shopping.xml" || path === "/sitemap.xml") return false;
  if (path.startsWith("/api/")) {
    if (request.method === "POST" && path === "/api/cart/check") return true; // SELECT-only
    return (request.method === "GET" || request.method === "HEAD") && [
      "/api/search/suggest", "/api/np/cities", "/api/np/warehouses", "/api/payment/methods",
    ].includes(path);
  }
  return request.method === "GET" || request.method === "HEAD";
}
function previewHeaders(response: Response): Response {
  const headers = new Headers(response.headers);
  headers.set("X-Robots-Tag", "noindex, nofollow, noarchive");
  headers.set("Cache-Control", "no-store");
  // Stamp only isolated Preview responses with the exact Workers Builds commit.
  headers.set("X-Firma-Preview-Commit", PREVIEW_BUILD_COMMIT);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export default {
  // Кэш публичных страниц перед Next.js (см. src/lib/page-cache.ts); PAGE_CACHE=off отключает его
  async fetch(request: Request, env: Record<string, unknown>, ctx: { waitUntil(p: Promise<unknown>): void }) {
    (globalThis as unknown as { __FIRMA_ENV?: unknown }).__FIRMA_ENV = env; // привязки Cloudflare (Hyperdrive) для src/lib/db.ts
    // Редиректы (www → основной домен, старые ссылки Prom) выполняются до Next.js; база нужна только для старых ссылок Prom
    const path = new URL(request.url).pathname;
    if (env.FIRMA_PREVIEW === "on") {
      if (path === "/robots.txt") {
        return new Response("User-agent: *\nDisallow: /\n", {
          headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive" },
        });
      }
      if (!previewAllowed(request)) {
        return new Response("Недоступно у тестовій версії магазину", {
          status: 403, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow, noarchive" },
        });
      }
      // Bypass legacy production redirects and never cache Preview HTML.
      const previewCache = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
      const result = previewCache
        ? await withPageCache(request, () => handler.fetch(request, env, ctx), ctx, { cache: previewCache, enabled: false })
        : await handler.fetch(request, env, ctx);
      return previewHeaders(result);
    }

    if (/^\/(?:(?:ua|ru)\/)?[pg]\d{5,}/.test(path)) for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
    const moved = await legacyRedirect(request);
    if (moved) return moved;
    const store = (globalThis as unknown as { caches?: { default?: Cache } }).caches?.default;
    if (!store) return handler.fetch(request, env, ctx);
    // Номер сборки нужен только публичным страницам из списка кэша; остальные запросы (админка, API, корзина…) его не ждут
    const version = pageRule(path) ? await buildVersion(request, env) : "";
    return withPageCache(request, () => handler.fetch(request, env, ctx), ctx, { cache: store, enabled: env.PAGE_CACHE !== "off" && (version !== "" || !pageRule(path)), version });
  },

  async scheduled(event: { scheduledTime: number; cron?: string }, env: Record<string, unknown>, ctx: { waitUntil(p: Promise<unknown>): void }) {
    // Next.js читает настройки из process.env; для запуска по расписанию переносим секреты туда сами
    for (const [k, v] of Object.entries(env)) if (typeof v === "string") process.env[k] = v;
    (globalThis as unknown as { __FIRMA_ENV?: unknown }).__FIRMA_ENV = env;
    const when = new Date(event.scheduledTime);
    ctx.waitUntil(event.cron === CRON_PROM ? runPromRefresh(when) : runScheduled(when));
  },
};

// Служебные классы OpenNext (нужны, только если подключён расширенный кэш; без них ничего не меняется)
// @ts-ignore
export { DOQueueHandler, DOShardedTagCache, BucketCachePurge } from "./.open-next/worker.js";
