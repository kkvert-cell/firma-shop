"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import MenuIcon from "./MenuIcon";
import SmartImage from "./SmartImage";
import { thumb } from "@/lib/image";
import { plural } from "@/lib/site";
import "./catalog-menu.css";

export type MenuChild = { id: string; name: string; slug: string; n: number; image?: string | null };
export type MenuGroup = { id: string; name: string; slug: string; n: number; image?: string | null; children: MenuChild[] };

// Мініатюра підгрупи: фото товару цієї підгрупи (лінива загрузка), а якщо фото немає — значок за назвою
function Thumb({ c, size }: { c: MenuChild; size: number }) {
  return (
    <span className="cat-menu-thumb-content">
      {/* Show an immediate icon while the CDN photo loads or if both URLs fail. */}
      <MenuIcon name={c.name} size={size} />
      {c.image && <SmartImage src={thumb(c.image, 120)} fallback={c.image} alt="" loading="eager" className="cat-menu-thumb-photo" />}
    </span>
  );
}

const goods = (n: number) => `${n} ${plural(n, ["товар", "товари", "товарів"])}`;

// Меню «Каталог»: на комп'ютері випадає панель (групи ліворуч, підгрупи праворуч), на телефоні — шторка зі списком, що розгортається.
// Значки груп — векторні (не вантажаться). Фото групи підвантажується лише для відкритої групи, коли панель уже відкрита.
export default function CatalogMenu({ groups }: { groups: MenuGroup[] }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState<string | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    // Return keyboard users to the Catalog button after closing the dialog.
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, []);

  useEffect(() => setOpen(false), [pathname]);
  useEffect(() => {
    if (!open) return;
    const panel = panelRef.current;
    // On phones focus the visible close control; focusing a group link would
    // activate and auto-expand its accordion before the shopper chooses it.
    const initialFocus = window.matchMedia("(min-width: 900px)").matches
      ? panel?.querySelector<HTMLElement>(".cat-menu-groups a.cat-menu-group")
      : panel?.querySelector<HTMLElement>(".cat-menu-close");
    initialFocus?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        close();
        return;
      }
      if (e.key !== "Tab" || !panel) return;
      // The menu acts as a modal: keep keyboard focus inside until closed.
      const focusables = Array.from(panel.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
      )).filter((el) => el.getClientRects().length > 0 && getComputedStyle(el).visibility !== "hidden");
      if (focusables.length === 0) return;
      const first = focusables[0], last = focusables[focusables.length - 1];
      if (e.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        e.preventDefault(); first.focus();
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open, close]);

  if (groups.length === 0) return null;
  const current = groups.find((g) => g.id === active) ?? groups[0];

  return (
    <div className="cat-menu">
      <button ref={triggerRef} type="button" className="cat-menu-btn" aria-label="Каталог" aria-expanded={open} aria-controls="cat-menu-panel" onClick={() => setOpen((v) => !v)}>
        <span className="cat-menu-burger" aria-hidden="true"><i /><i /><i /></span>
        <span className="cat-menu-btn-label">Каталог</span>
      </button>
      {open && (
        <>
          <div className="cat-menu-backdrop" onClick={close} />
          <div ref={panelRef} id="cat-menu-panel" className="cat-menu-panel" role="dialog" aria-modal="true" aria-label="Каталог товарів">
            <div className="cat-menu-top">
              <strong>Каталог</strong>
              <button type="button" className="cat-menu-close" aria-label="Закрити меню" onClick={close}>✕</button>
            </div>
            <div className="cat-menu-body">
              <ul className="cat-menu-groups">
                {groups.map((g) => (
                  <li key={g.id} className={g.id === current.id ? "is-active" : undefined}>
                    <div className="cat-menu-row">
                      <Link href={`/catalog/${g.slug}`} className="cat-menu-group" onMouseEnter={() => setActive(g.id)} onFocus={() => setActive(g.id)}>
                        <span className="cat-menu-ico"><MenuIcon name={g.name} /></span>
                        <span className="cat-menu-gname">{g.name}</span>
                        <span className="cat-menu-n">{g.n}</span>
                      </Link>
                      {g.children.length > 0 && (
                        <button
                          type="button"
                          className="cat-menu-chev"
                          aria-label={`Підгрупи: ${g.name}`}
                          aria-expanded={active === g.id}
                          onClick={() => setActive(active === g.id ? null : g.id)}
                        >
                          ▾
                        </button>
                      )}
                    </div>
                    {active === g.id && g.children.length > 0 && (
                      <ul className="cat-menu-kids">
                        {g.children.map((c) => (
                          <li key={c.id}>
                            <Link href={`/catalog/${c.slug}`}>
                              <span className="cat-menu-kid-img"><Thumb c={c} size={18} /></span>
                              <span className="cat-menu-kid-name">{c.name}</span>
                              <span className="cat-menu-n">{c.n}</span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ul>
              <div className="cat-menu-sub">
                <div className="cat-menu-sub-in" key={current.id}>
                  <Link href={`/catalog/${current.slug}`} className="cat-menu-hero">
                    <span className="cat-menu-hero-img">
                      {current.image ? <SmartImage src={thumb(current.image, 160)} fallback={current.image} alt="" /> : <MenuIcon name={current.name} size={34} />}
                    </span>
                    <span className="cat-menu-hero-text">
                      <strong>{current.name}</strong>
                      <small>{goods(current.n)} · дивитись усе →</small>
                    </span>
                  </Link>
                  {current.children.length > 0 ? (
                    <ul className="cat-menu-tiles">
                      {current.children.map((c) => (
                        <li key={c.id}>
                          <Link href={`/catalog/${c.slug}`} className="cat-menu-tile">
                            <span className="cat-menu-tile-img"><Thumb c={c} size={22} /></span>
                            <span className="cat-menu-tile-name">{c.name}</span>
                            <span className="cat-menu-n">{c.n}</span>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="muted small">У цій групі немає підгруп.</p>
                  )}
                </div>
              </div>
            </div>
            <div className="cat-menu-foot"><span className="cat-menu-count-note">Числа показують товари в наявності</span><Link href="/catalog">Усі групи</Link></div>
          </div>
        </>
      )}
    </div>
  );
}
