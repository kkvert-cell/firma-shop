// ============================================================================
// 301-редиректы: «www» и старая адреса workers.dev → основной домен, а также старые ссылки Prom.ua → новые адреса.
// Раньше это делал src/proxy.ts (Next.js middleware), но он заставлял сборку включать второй полный слой Next.js
// и модуль картинок (около 1,2 МБ в сжатом виде). Теперь то же самое выполняется в worker.ts ДО Next.js, поэтому
// здесь только обычный Request/Response, без импортов из next/*.
//  • Товар: /p<id>-название[.html] (в т.ч. с префиксом /ua/ или /ru/) → /product/<наш адрес>.
//    Ищем по id товара на Проме (externalId), поэтому редирект работает без ручных таблиц.
//  • Категория: /g<id>-название[.html] → группа по номеру из YML, иначе общий каталог.
//  • Любую ссылку можно задать вручную в таблице Redirect (oldPath → newPath).
// Если база недоступна — отвечаем 503 + Retry-After (временный сбой), а не 404: иначе Google решит, что старая ссылка
// удалена навсегда. Редиректы www/workers.dev базу не используют и работают всегда.
// ============================================================================

import { getSql } from "./db";
import { canonicalRedirect } from "./canonical";
import { SITE_URL } from "./site";

const OLD_PROM = /^\/(?:(?:ua|ru)\/)?([pg])(\d{5,})(?:-[^/]*)?(?:\.html)?\/?$/;
// Те же исключения, что были у matcher в proxy.ts: статика Next.js, favicon и фирменные картинки
const SKIPPED = /^\/(?:_next\/static|_next\/image|favicon\.ico|brand\/)/;

type Tag = (strings: TemplateStringsArray, ...values: unknown[]) => Promise<unknown>;
type Opts = { sql?: () => Tag; siteUrl?: string };

const redirect = (to: string | URL, status: 301 | 302) => Response.redirect(typeof to === "string" ? to : to.toString(), status);

// Временный сбой базы: 503, робот зайдёт позже. Не кэшируется.
const unavailable = (head: boolean) =>
  new Response(head ? null : "Сервіс тимчасово недоступний. Спробуйте за кілька хвилин.", {
    status: 503,
    headers: { "content-type": "text/plain; charset=utf-8", "retry-after": "120", "cache-control": "no-store" },
  });

// Возвращает ответ-редирект или null, если запрос нужно передать Next.js как обычно
export async function legacyRedirect(request: Request, opts: Opts = {}): Promise<Response | null> {
  const url = new URL(request.url);
  const path = url.pathname;
  if (SKIPPED.test(path)) return null;

  const canonical = canonicalRedirect({
    host: request.headers.get("host") ?? url.host,
    pathname: path,
    search: url.search,
    method: request.method,
    siteUrl: opts.siteUrl ?? SITE_URL,
  });
  if (canonical) return redirect(canonical, 301);

  const m = OLD_PROM.exec(path);
  if (!m) return null;
  const [, kind, id] = m;

  try {
    const sql = (opts.sql ?? (getSql as unknown as () => Tag))();
    const bare = path.replace(/^\/(?:ua|ru)(?=\/)/, "");

    // 1) ручная таблица соответствий
    const manual = (await sql`
      SELECT "newPath" FROM "Redirect" WHERE "oldPath" = ANY(${[path, bare]}) AND "newPath" IS NOT NULL LIMIT 1
    `) as { newPath: string }[];
    if (manual[0]?.newPath) return redirect(new URL(manual[0].newPath, request.url), 301);

    // 2) товар: ищем по id с Прома
    if (kind === "p") {
      const rows = (await sql`SELECT slug FROM "Product" WHERE "externalId" = ${id} LIMIT 1`) as { slug: string }[];
      if (rows[0]) return redirect(new URL(`/product/${rows[0].slug}`, request.url), 301);
      return null; // товара больше нет — обычная страница 404
    }

    // 3) группа продавца: номер в старой ссылке (/g93431534-…) совпадает с номером группы в YML
    const grp = (await sql`SELECT slug FROM "Category" WHERE "promId" = ${id} AND "isActive" = true LIMIT 1`) as { slug: string }[];
    if (grp[0]) return redirect(new URL(`/catalog/${grp[0].slug}`, request.url), 301);

    // 4) категория без записи в таблице: ведём в каталог (временно, чтобы позже можно было уточнить)
    return redirect(new URL("/catalog", request.url), 302);
  } catch (err) {
    // Ошибка базы (или подключения): это не «товара нет», а временный сбой — просим зайти позже
    console.error("Помилка перевірки редіректу:", err);
    return unavailable(request.method === "HEAD");
  }
}
