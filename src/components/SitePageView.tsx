import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { getRunner } from "@/lib/catalog";
import { jsonLd } from "@/lib/seo";
import { defaultMarkup, ensureCmsTable, findDefault, getOverride, parseMarkup, type ParsedPage } from "@/lib/site-pages";
import { hyphenateText, typo } from "@/lib/text-format";

// Окрема сторінка сайту (/contacts, /about), текст якої можна змінити в адмінці (розділ «Сторінки»).
// Текст береться з бази (таблиця CmsPage), а якщо його там немає або база не відповіла, показується стандартний з legal-pages.ts.
// Оформлення те саме, що в src/app/info/[slug]/page.tsx. Додатково в тексті працюють посилання: [текст](/адреса), [текст](tel:…), [текст](mailto:…), [текст](https://…).

const LINK = /\[([^\]\n]+)\]\(((?:\/(?!\/)|tel:|mailto:|https?:\/\/)[^)\s]+)\)/g;
const plain = (s: string) => hyphenateText(typo(s));

function Inline({ text }: { text: string }) {
  const out: ReactNode[] = [];
  let last = 0;
  let n = 0;
  for (const m of text.matchAll(LINK)) {
    const at = m.index ?? 0;
    if (at > last) out.push(plain(text.slice(last, at)));
    const [, label, href] = m;
    out.push(
      href.startsWith("/") ? (
        <Link key={n++} href={href}>{label}</Link>
      ) : (
        <a key={n++} href={href} {...(href.startsWith("http") ? { rel: "noopener noreferrer" } : {})}>{label}</a>
      )
    );
    last = at + m[0].length;
  }
  if (last < text.length) out.push(plain(text.slice(last)));
  return <>{out}</>;
}

export default async function SitePageView({ slug, ld }: { slug: string; ld?: unknown }) {
  const page = findDefault(slug);
  if (!page) notFound();

  // Стандартний текст теж проходить через розбір тексту (як збережений), щоб сторінка до й після редагування виглядала однаково.
  // Збій бази тут позначається в db.ts, тому кеш сторінок не запам'ятає такий варіант і не віддасть його як успішний.
  let text: ParsedPage = parseMarkup(defaultMarkup(page));
  try {
    const run = getRunner();
    await ensureCmsTable(run);
    const saved = await getOverride(run, slug);
    if (saved) text = parseMarkup(saved);
  } catch (err) {
    console.error("Не вдалося прочитати текст сторінки:", err);
  }

  return (
    <main>
      {ld ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLd(ld) }} /> : null}
      <h1 className="heading page-title">{page.title}</h1>
      {text.lead.map((t, i) => <p key={i} className="muted legal-lead"><Inline text={t} /></p>)}
      {text.sections.map((s, i) => (
        <section key={i} className="legal-section">
          {s.h && <h2 className="heading section-title">{s.h}</h2>}
          <div className="rt">
            {s.blocks.map((b, j) =>
              b.t === "p" ? <p key={j}><Inline text={b.text} /></p>
              : b.t === "h3" ? <h3 key={j}>{typo(b.text)}</h3>
              : <ul key={j}>{b.items.map((it, k) => <li key={k}><Inline text={it} /></li>)}</ul>
            )}
          </div>
        </section>
      ))}
      <p><Link href="/">← На головну</Link></p>
    </main>
  );
}
