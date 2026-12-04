import Link from "next/link";
import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/admin-auth";
import { getRunner } from "@/lib/catalog";
import { defaultMarkup, findDefault, getOverride } from "@/lib/site-pages";

export const dynamic = "force-dynamic";

const OK: Record<string, string> = {
  saved: "Збережено. На сайті текст оновиться одразу або протягом 5 хвилин.",
  reset: "Повернено стандартний текст.",
};

export default async function AdminPageEdit({ params, searchParams }: { params: Promise<{ slug: string }>; searchParams: Promise<{ ok?: string; err?: string }> }) {
  await requireAdmin();
  const { slug } = await params;
  const sp = await searchParams;
  const page = findDefault(slug);
  if (!page) notFound();

  let saved: string | null = null;
  let failed = false;
  try {
    saved = await getOverride(getRunner(), slug);
  } catch (e) {
    console.error("admin page edit:", e);
    failed = true;
  }

  return (
    <main className="adm-main">
      <p><Link href="/admin/pages">← Усі сторінки</Link></p>
      <h1 className="heading page-title">{page.title}</h1>
      {sp.ok && OK[sp.ok] && <p className="notice">{OK[sp.ok]}</p>}
      {sp.err && <p className="notice error">{sp.err.slice(0, 300)}</p>}
      {failed && <p className="notice error">Не вдалося прочитати збережений текст, показано стандартний. Збереження зараз може не спрацювати.</p>}
      <p className="muted small">
        {saved ? "Зараз на сайті ваш текст." : "Зараз на сайті стандартний текст."} <Link href={page.path}>Подивитись на сайті</Link>
      </p>

      <form action="/api/admin/pages" method="post" className="checkout-form adm-form">
        <input type="hidden" name="op" value="save" />
        <input type="hidden" name="slug" value={slug} />
        <label>Текст сторінки
          <textarea name="content" rows={28} defaultValue={saved ?? defaultMarkup(page)} maxLength={30000} required spellCheck />
          <span className="muted small">Рядок, що починається з «## », це заголовок розділу; «### » — підзаголовок; «- » — пункт списку. Кожен інший рядок — окремий абзац. Текст до першого «##» — вступ під заголовком сторінки.{page.links && " Посилання: [текст](адреса), наприклад [Доставка і оплата](/info/delivery-and-payment), [+38 000 000 00 00](tel:+380000000000) або [пошта](mailto:name@example.com)."}</span>
        </label>
        <button type="submit" className="btn-primary">Зберегти</button>
      </form>

      {saved && (
        <section className="card adm-block">
          <h2 className="heading section-title">Стандартний текст</h2>
          <form action="/api/admin/pages" method="post" className="adm-delete">
            <input type="hidden" name="op" value="reset" />
            <input type="hidden" name="slug" value={slug} />
            <label className="check"><input type="checkbox" required /> Так, повернути стандартний текст (ваш буде видалено)</label>
            <button type="submit" className="btn-secondary">Повернути стандартний текст</button>
          </form>
        </section>
      )}
    </main>
  );
}
