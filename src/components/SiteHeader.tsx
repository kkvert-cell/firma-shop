import Link from "next/link";
import { SHOP_PHONE, SHOP_PHONE_TEXT } from "@/lib/site";
import { getRunner } from "@/lib/catalog";
import { getCatalogTree } from "@/lib/catalog-tree";
import CartLink from "./CartLink";
import SearchBox from "./SearchBox";
import CatalogMenu, { type MenuGroup } from "./CatalogMenu";

async function loadMenu(): Promise<MenuGroup[]> {
  try {
    const tree = await getCatalogTree(getRunner());
    return tree.map((g) => ({
      id: g.id, name: g.name, slug: g.slug, n: g.n, image: g.image,
      children: g.children.map((c) => ({ id: c.id, name: c.name, slug: c.slug, n: c.n, image: c.image })),
    }));
  } catch (err) {
    console.error("Не вдалося завантажити меню каталогу:", err);
    return [];
  }
}

export default async function SiteHeader() {
  const groups = await loadMenu();
  return (
    <header className="site-header">
      <div className="site-header-inner">
        <Link href="/" className="brand" aria-label="Firma SHOP — на головну">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/brand/mark-64.png" width={36} height={36} alt="" />
          <span className="brand-text"><small>FIRMA</small><b>SHOP</b></span>
        </Link>
        <CatalogMenu groups={groups} />
        <SearchBox className="header-search" placeholder="Назва або артикул" />
        <a href={`tel:${SHOP_PHONE}`} className="header-link header-phone">{SHOP_PHONE_TEXT}</a>
        <Link href="/account" className="header-link header-account" aria-label="Особистий кабінет">
          <svg className="header-account-icon" width={22} height={22} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <circle cx="12" cy="8" r="3.5" />
            <path d="M4.5 20c.6-4.3 3-6 7.5-6s6.9 1.7 7.5 6" />
          </svg>
          <span className="header-account-text">Кабінет</span>
        </Link>
        <CartLink />
      </div>
    </header>
  );
}
