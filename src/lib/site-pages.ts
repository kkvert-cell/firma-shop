// Редагування службових сторінок (Доставка і оплата, Умови акцій тощо) з адмінки.
// Збережений текст лежить у таблиці "CmsPage" (вона є в схемі проєкту; якщо її раптом немає, створюється сама).
// Поки текст не змінювали, сторінка показує стандартний текст з legal-pages.ts.
//
// Формат тексту в полі редагування (простий, без HTML):
//   ## Заголовок розділу
//   ### Підзаголовок
//   - пункт списку   (також «* » або «• »)
//   будь-який інший рядок — окремий абзац. Текст до першого «##» — вступ під заголовком сторінки.

import type { Run } from "./catalog";
import { extraPages, legalPages, type Block, type LegalPage } from "./legal-pages";
import { SITE_URL } from "./site";

export type PageSection = { h: string; blocks: Block[] };
export type ParsedPage = { lead: string[]; sections: PageSection[] };

export const MAX_PAGE_TEXT = 30000;

// Редаговані сторінки: «Умови» (/info/<slug>, їх показує src/app/info/[slug]/page.tsx) і окремі сторінки з власною адресою
// (/contacts, /about, їх показує src/components/SitePageView.tsx). links: у тексті працюють посилання [текст](адреса).
export type SitePage = LegalPage & { path: string; links: boolean };
export const sitePages = (): SitePage[] => [
  ...legalPages().map((p): SitePage => ({ ...p, path: `/info/${p.slug}`, links: false })),
  ...extraPages().map((p): SitePage => ({ ...p, path: `/${p.slug}`, links: true })),
];
export const editableSlugs = () => sitePages().map((p) => p.slug);
export const findDefault = (slug: string): SitePage | undefined => sitePages().find((p) => p.slug === slug);

// ---------- Текст ⇄ структура ----------

const ITEM = /^[-*•]\s+(\S.*)$/;

export function parseMarkup(src: string): ParsedPage {
  const lead: string[] = [];
  const sections: PageSection[] = [];
  let cur: PageSection | null = null;
  let list: string[] | null = null;
  let inLead = true;

  const closeList = () => {
    list = null;
  };
  // Блок, який не може стояти у вступі (список, підзаголовок): відкриваємо розділ без заголовка
  const target = (): PageSection => {
    if (!cur) {
      cur = { h: "", blocks: [] };
      sections.push(cur);
      inLead = false;
    }
    return cur;
  };

  for (const raw of src.replace(/\r\n?/g, "\n").split("\n")) {
    const line = raw.replace(/[\u00a0\t ]+/g, " ").trim();
    if (!line) {
      closeList();
      continue;
    }
    const h2 = /^##(?!#)\s*(.*)$/.exec(line);
    if (h2) {
      closeList();
      cur = { h: h2[1].trim(), blocks: [] };
      sections.push(cur);
      inLead = false;
      continue;
    }
    const h3 = /^###\s*(.*)$/.exec(line);
    if (h3) {
      closeList();
      if (h3[1].trim()) target().blocks.push({ t: "h3", text: h3[1].trim() });
      continue;
    }
    const li = ITEM.exec(line);
    if (li) {
      const sec = target();
      if (!list) {
        const b: Block = { t: "ul", items: [] };
        sec.blocks.push(b);
        list = b.items;
      }
      list.push(li[1].trim());
      continue;
    }
    closeList();
    if (inLead && !cur) lead.push(line);
    else target().blocks.push({ t: "p", text: line });
  }
  return { lead, sections };
}

export function defaultParsed(page: LegalPage): ParsedPage {
  return {
    lead: page.lead ? [page.lead] : [],
    sections: page.sections.map((s) => ({ h: s.h, blocks: s.blocks ?? (s.p ?? []).map((text): Block => ({ t: "p", text })) })),
  };
}

export function toMarkup(p: ParsedPage): string {
  const out: string[] = [];
  for (const l of p.lead) out.push(l, "");
  for (const s of p.sections) {
    if (s.h) out.push(`## ${s.h}`);
    for (const b of s.blocks) {
      if (b.t === "p") out.push(b.text, "");
      else if (b.t === "h3") out.push(`### ${b.text}`);
      else {
        for (const it of b.items) out.push(`- ${it}`);
        out.push("");
      }
    }
    if (out[out.length - 1] !== "") out.push("");
  }
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

export const defaultMarkup = (page: LegalPage) => toMarkup(defaultParsed(page));

// Перевірка тексту з форми: повертає охайний текст або повідомлення про помилку
export function cleanText(v: unknown): { ok: true; text: string } | { ok: false; error: string } {
  const text = String(v ?? "").replace(/\r\n?/g, "\n").replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "").trim();
  if (!text) return { ok: false, error: "Текст порожній. Щоб повернути стандартний текст, скористайтеся кнопкою «Повернути стандартний текст»." };
  if (text.length > MAX_PAGE_TEXT) return { ok: false, error: `Текст завеликий (понад ${MAX_PAGE_TEXT} символів).` };
  const p = parseMarkup(text);
  if (p.lead.length === 0 && p.sections.every((s) => s.blocks.length === 0 && !s.h)) return { ok: false, error: "У тексті немає жодного абзацу." };
  return { ok: true, text };
}

// ---------- База ----------

let ready: Promise<void> | null = null;

// Таблиця є в схемі проєкту (CmsPage). Якщо її немає, команда створює її; якщо є, нічого не змінює.
export function ensureCmsTable(run: Run): Promise<void> {
  ready ??= run(
    `CREATE TABLE IF NOT EXISTS "CmsPage" (
       "id" TEXT NOT NULL DEFAULT gen_random_uuid()::text PRIMARY KEY,
       "slug" TEXT NOT NULL UNIQUE,
       "title" TEXT NOT NULL,
       "content" TEXT NOT NULL,
       "seoTitle" TEXT,
       "seoDescription" TEXT)`,
    []
  )
    .then(() => undefined)
    .catch((e) => {
      ready = null;
      throw e;
    });
  return ready;
}

export async function getOverride(run: Run, slug: string): Promise<string | null> {
  await ensureCmsTable(run);
  const r = await run(`SELECT content FROM "CmsPage" WHERE slug = $1 LIMIT 1`, [slug]);
  const c = r[0] ? String(r[0].content ?? "") : "";
  return c.trim() ? c : null;
}

export async function listOverrides(run: Run): Promise<Set<string>> {
  await ensureCmsTable(run);
  const r = await run(`SELECT slug FROM "CmsPage" WHERE slug = ANY($1::text[])`, [editableSlugs()]);
  return new Set(r.map((x) => String(x.slug)));
}

// Оновлює запис, а якщо його ще немає, створює (одним запитом, без залежності від унікального індексу)
export async function saveOverride(run: Run, slug: string, title: string, content: string): Promise<void> {
  await ensureCmsTable(run);
  await run(
    `WITH u AS (UPDATE "CmsPage" SET title = $2, content = $3 WHERE slug = $1 RETURNING 1)
     INSERT INTO "CmsPage"(id, slug, title, content)
     SELECT gen_random_uuid()::text, $1::text, $2::text, $3::text WHERE NOT EXISTS (SELECT 1 FROM u)`,
    [slug, title, content]
  );
}

export async function resetOverride(run: Run, slug: string): Promise<void> {
  await ensureCmsTable(run);
  await run(`DELETE FROM "CmsPage" WHERE slug = $1`, [slug]);
}

// Прибирає збережену копію сторінки з кешу Cloudflare. Ключ кешу залежить від адреси, з якої прийшов запит, тому чистимо
// і за основною адресою сайту, і за адресою поточного запиту (extraOrigin).
// Кеш Cloudflare окремий у кожному дата-центрі: тут копія зникає одразу, в інших оновиться самою за кілька хвилин (див. pageRule у page-cache.ts).
export async function purgeInfoCache(slug: string, extraOrigin?: string): Promise<void> {
  try {
    const c = (globalThis as unknown as { caches?: { default?: { delete(r: Request): Promise<boolean> } } }).caches?.default;
    if (!c) return;
    const origins = new Set([SITE_URL]);
    if (extraOrigin && /^https?:\/\/[^/]+$/.test(extraOrigin)) origins.add(extraOrigin);
    const path = findDefault(slug)?.path ?? `/info/${slug}`;
    for (const o of origins) await c.delete(new Request(`${o}${path}`, { method: "GET" }));
  } catch {
    // кеш недоступний (локальна розробка): сторінка оновиться за кілька хвилин
  }
}
