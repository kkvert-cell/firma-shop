import Link from "next/link";
import { requireAdmin } from "@/lib/admin-auth";
import { getRunner } from "@/lib/catalog";
import { legalPages } from "@/lib/legal-pages";
import { listOverrides } from "@/lib/site-pages";

export const dynamic = "force-dynamic";

export default async function AdminPages() {
  await requireAdmin();
  let changed = new Set<string>();
  let failed = false;
  try {
    changed = await listOverrides(getRunner());
  } catch (e) {
    console.error("admin pages:", e);
    failed = true;
  }
  return (
    <main className="adm-main">
      <h1 className="heading page-title">Сторінки</h1>
      {failed && <p className="notice error">Не вдалося прочитати збережені тексти. Спробуйте оновити сторінку.</p>}
      <p className="muted small">Тексти сторінок «Доставка і оплата», «Умови акцій» тощо. Натисніть на сторінку, щоб змінити її текст.</p>
      <ul className="adm-list">
        {legalPages().map((p) => (
          <li key={p.slug}>
            <Link href={`/admin/pages/${p.slug}`} className="adm-row">
              <span className="adm-row-main">{p.title}</span>
              <span className="adm-row-sub">/info/{p.slug}</span>
              <span className="adm-chips">{changed.has(p.slug) ? <span className="chip warn">текст змінено</span> : <span className="chip mute">стандартний текст</span>}</span>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
