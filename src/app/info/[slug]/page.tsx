import { notFound } from "next/navigation";
import type { Metadata } from "next";
import Link from "next/link";
import { legalPages } from "@/lib/legal-pages";
import { sellerReady } from "@/lib/legal";
import { hyphenateText, typo } from "@/lib/text-format";
import { getRunner } from "@/lib/catalog";
import { defaultParsed, ensureCmsTable, getOverride, parseMarkup, type ParsedPage } from "@/lib/site-pages";

// Текст сторінки може бути змінений в адмінці й лежить у базі, тому сторінка збирається під час запиту, а не під час збірки сайту
export const dynamic = "force-dynamic";

type Props = { params: Promise<{ slug: string }> };

export function generateStaticParams() {
  return legalPages().map((p) => ({ slug: p.slug }));
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug } = await params;
  const page = legalPages().find((p) => p.slug === slug);
  return { title: page?.title ?? "Інформація", robots: sellerReady() ? undefined : { index: false, follow: false } };
}

export default async function InfoPage({ params }: Props) {
  const { slug } = await params;
  const page = legalPages().find((p) => p.slug === slug);
  if (!page) notFound();

  // Текст, збережений в адмінці, має перевагу; якщо його немає (або база не відповіла), показуємо стандартний.
  // Збій бази тут позначається в db.ts, тому кеш сторінок не запам'ятає такий варіант і не віддасть його як успішний.
  let text: ParsedPage = defaultParsed(page);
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
      {!sellerReady() && (
        <p className="notice">Службова помітка: реквізити продавця ще не заповнені (файл src/lib/legal.ts). Перед запуском сайту їх потрібно вказати.</p>
      )}
      <h1 className="heading page-title">{page.title}</h1>
      {text.lead.map((t, i) => <p key={i} className="muted legal-lead">{hyphenateText(typo(t))}</p>)}
      {text.sections.map((s, i) => (
        <section key={i} className="legal-section">
          {s.h && <h2 className="heading section-title">{s.h}</h2>}
          <div className="rt">
            {s.blocks.map((b, j) =>
              b.t === "p" ? <p key={j}>{hyphenateText(typo(b.text))}</p>
              : b.t === "h3" ? <h3 key={j}>{typo(b.text)}</h3>
              : <ul key={j}>{b.items.map((it, k) => <li key={k}>{hyphenateText(typo(it))}</li>)}</ul>
            )}
          </div>
        </section>
      ))}
      <p><Link href="/">← На головну</Link></p>
    </main>
  );
}
