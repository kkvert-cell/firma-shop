// Товарный фид для Google Merchant Center (RSS 2.0 + пространство имён g:). Адрес: /google-shopping.xml.
// Цена и акции считаются тем же SQL-выражением, которым сайт показывает цены (SALE_ACTIVE из sales.ts),
// поэтому цена в фиде всегда совпадает с ценой на сайте и при оформлении заказа.
//   • price        — «обычная» цена; если акция действует, это oldPrice (зачёркнутая на сайте)
//   • sale_price   — цена, по которой товар продаётся сейчас (price), только пока акция действует
//   • sale_price_effective_date — фактические даты акции (saleStartsAt / saleEndsAt)
//   • id           — Product.sku («prom-<id в Prom>»): не меняется при синхронизации и пересборке базы
// GTIN и MPN не передаются (в базе нет достоверных данных), вместо них identifier_exists = no.

import type { Run } from "./catalog";
import { SALE_ACTIVE } from "./sales";
import { normalizeDescription } from "./text-format";

export type FeedRow = {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  price: string; // numeric как текст
  oldPrice: string | null;
  saleActive: boolean;
  saleStartsAt: Date | string | null;
  saleEndsAt: Date | string | null;
  isAvailable: boolean;
  currency: string | null;
  brand: string | null;
  category: string | null;
  images: string[] | null;
};

// Один запрос на весь фид (без запросов на каждый товар)
export async function loadFeedRows(run: Run): Promise<FeedRow[]> {
  const rows = await run(
    `SELECT p.sku AS id, p.name, p.slug, p.description, p.price::text AS price, p."oldPrice"::text AS "oldPrice",
            (${SALE_ACTIVE}) AS "saleActive", p."saleStartsAt", p."saleEndsAt", p."isAvailable", p.currency,
            b.name AS brand, c.path AS category, im.urls AS images
       FROM "Product" p
       LEFT JOIN "Brand" b ON b.id = p."brandId"
       LEFT JOIN "Category" c ON c.id = p."categoryId"
       LEFT JOIN LATERAL (
         SELECT array_agg(x.url ORDER BY x."sortOrder", x.id) AS urls
           FROM (SELECT i.url, i."sortOrder", i.id FROM "ProductImage" i WHERE i."productId" = p.id ORDER BY i."sortOrder", i.id LIMIT 11) x
       ) im ON true
      WHERE p."isHidden" = false AND p.price > 0 AND p.slug IS NOT NULL AND p.sku IS NOT NULL
      ORDER BY p.sku`
  );
  return rows as unknown as FeedRow[];
}

// ---- вспомогательные функции ----
// Флаг u: корректные пары (эмодзи) остаются, удаляются только «одинокие» половинки пар и управляющие символы
const BAD_XML = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\ufffe\uffff\ud800-\udfff]/gu; // символы, недопустимые в XML 1.0
export const xmlEscape = (s: string) =>
  s.replace(BAD_XML, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&apos;");

// Обрезка по границе слова
function cut(s: string, max: number): string {
  if (s.length <= max) return s;
  const head = s.slice(0, max);
  const sp = head.lastIndexOf(" ");
  return (sp > max * 0.6 ? head.slice(0, sp) : head).trim();
}

const PLACEHOLDER_BRAND = /^(без бренду?|без бренда|бренд відсутній|no ?brand|noname|no name|unbranded|не вказано|не указан|n\/a|-|—|\?)$/i;
const TEST_PRODUCT = /^(тест|test)([\s\-_:.,)]|$)/i; // «Тест …», «Test …»: тестовые карточки

const ABS_URL = /^https?:\/\//i;
export const toAbsoluteImage = (u: string, site: string) => (ABS_URL.test(u) ? u : u.startsWith("//") ? `https:${u}` : u.startsWith("/") ? `${site}${u}` : "");

const money = (v: string, cur: string) => `${Number(v).toFixed(2)} ${cur}`;
// Дата для Google: ISO 8601 в UTC с секундами
const iso = (d: Date | string) => new Date(d).toISOString().replace(/\.\d{3}Z$/, "Z");

export type FeedStats = { total: number; included: number; withSale: number; outOfStock: number; skippedNoImage: number; skippedTest: number; skippedOther: number };

export function buildGoogleFeed(rows: FeedRow[], opts: { siteUrl: string; siteName: string; now?: Date }): { xml: string; stats: FeedStats } {
  const site = opts.siteUrl.replace(/\/$/, "");
  const now = opts.now ?? new Date();
  const stats: FeedStats = { total: rows.length, included: 0, withSale: 0, outOfStock: 0, skippedNoImage: 0, skippedTest: 0, skippedOther: 0 };
  const seen = new Set<string>();
  const items: string[] = [];

  for (const r of rows) {
    const id = String(r.id ?? "").trim();
    const title = cut(String(r.name ?? "").replace(/\s+/g, " ").trim(), 150);
    if (!id || id.length > 50 || !title || !r.slug || seen.has(id)) { stats.skippedOther++; continue; }
    if (TEST_PRODUCT.test(title)) { stats.skippedTest++; continue; }
    const imgs = (r.images ?? []).map((u) => toAbsoluteImage(String(u), site)).filter(Boolean);
    if (!imgs.length) { stats.skippedNoImage++; continue; } // image_link обязателен
    const cur = /^[A-Za-z]{3}$/.test(r.currency ?? "") ? String(r.currency).toUpperCase() : "UAH";
    const price = Number(r.price);
    if (!Number.isFinite(price) || price <= 0) { stats.skippedOther++; continue; }
    seen.add(id);

    const desc = cut(normalizeDescription(r.description).replace(/\s+/g, " ").trim() || title, 5000);
    const link = `${site}/product/${r.slug}`; // канонический адрес карточки (тот же, что в sitemap.xml и JSON-LD)
    const sale = r.saleActive && r.oldPrice != null && Number(r.oldPrice) > price && r.saleEndsAt;
    const brand = r.brand && !PLACEHOLDER_BRAND.test(r.brand.trim()) ? r.brand.trim().slice(0, 70) : "";
    const type = r.category && !/^без групи$/i.test(r.category.trim()) ? cut(r.category.trim(), 750) : "";

    const f: string[] = [];
    f.push(`<g:id>${xmlEscape(id)}</g:id>`);
    f.push(`<title>${xmlEscape(title)}</title>`);
    f.push(`<description>${xmlEscape(desc)}</description>`);
    f.push(`<link>${xmlEscape(link)}</link>`);
    f.push(`<g:image_link>${xmlEscape(imgs[0])}</g:image_link>`);
    for (const u of imgs.slice(1, 11)) f.push(`<g:additional_image_link>${xmlEscape(u)}</g:additional_image_link>`);
    f.push(`<g:availability>${r.isAvailable ? "in_stock" : "out_of_stock"}</g:availability>`);
    if (sale) {
      f.push(`<g:price>${money(String(r.oldPrice), cur)}</g:price>`);
      f.push(`<g:sale_price>${money(r.price, cur)}</g:sale_price>`);
      f.push(`<g:sale_price_effective_date>${iso(r.saleStartsAt ?? now)}/${iso(r.saleEndsAt as Date | string)}</g:sale_price_effective_date>`);
      stats.withSale++;
    } else {
      f.push(`<g:price>${money(r.price, cur)}</g:price>`);
    }
    f.push(`<g:condition>new</g:condition>`);
    if (brand) f.push(`<g:brand>${xmlEscape(brand)}</g:brand>`);
    f.push(`<g:identifier_exists>no</g:identifier_exists>`);
    if (type) f.push(`<g:product_type>${xmlEscape(type)}</g:product_type>`);
    items.push(`    <item>\n      ${f.join("\n      ")}\n    </item>`);
    stats.included++;
    if (!r.isAvailable) stats.outOfStock++;
  }

  const xml =
    `<?xml version="1.0" encoding="UTF-8"?>\n` +
    `<rss xmlns:g="http://base.google.com/ns/1.0" version="2.0">\n  <channel>\n` +
    `    <title>${xmlEscape(opts.siteName)}</title>\n    <link>${xmlEscape(site)}</link>\n` +
    `    <description>${xmlEscape(`Товари ${opts.siteName}: вимірювальний та ручний інструмент`)}</description>\n` +
    items.join("\n") +
    `\n  </channel>\n</rss>\n`;
  return { xml, stats };
}
