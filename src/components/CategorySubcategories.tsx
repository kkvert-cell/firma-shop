"use client";

import { useState } from "react";
import Link from "next/link";
import SmartImage from "./SmartImage";
import { thumb } from "@/lib/image";
import type { SubCategory } from "@/lib/catalog";

// Merge PR #13's compact mobile six-item navigation with PR #16's
// eight-item expandable desktop navigation. All links remain SSR-rendered.
// Each viewport has its own expansion state so breakpoint changes do not
// unintentionally hide options selected on the other layout.
const MOBILE_VISIBLE = 6;
const DESKTOP_VISIBLE = 8;

export default function CategorySubcategories({ subs }: { subs: SubCategory[] }) {
  const [mobileExpanded, setMobileExpanded] = useState(false);
  const [desktopExpanded, setDesktopExpanded] = useState(false);
  const id = "category-subcategory-list";
  return (
    <nav className={`catalog-subnav category-subnav${mobileExpanded ? " is-expanded" : ""}`} aria-label="Підгрупи">
      <div className="catalog-subnav-heading">
        <h2>Підкатегорії</h2>
        <span>{subs.length} напрямів</span>
      </div>
      <div id={id} className={`sub-tiles catalog-sub-tiles${desktopExpanded ? " is-expanded" : ""}`}>
        {subs.map((s, i) => (
          <Link key={s.id} href={`/catalog/${s.slug}`} className={`sub-tile${i >= DESKTOP_VISIBLE ? " catalog-sub-extra" : ""}`}>
            <span className="sub-tile-img">
              {s.image ? <SmartImage src={thumb(s.image, 120)} fallback={s.image} alt="" /> : null}
            </span>
            <span className="sub-tile-name">{s.name}</span>
            <span className="sub-tile-n">{s.n}</span>
          </Link>
        ))}
      </div>
      {subs.length > MOBILE_VISIBLE && (
        <button type="button" className="category-subnav-toggle"
          aria-expanded={mobileExpanded} aria-controls={id}
          onClick={() => setMobileExpanded((value) => !value)}>
          {mobileExpanded ? "Згорнути підкатегорії" : `Показати всі підкатегорії (${subs.length})`}
          <span aria-hidden="true">{mobileExpanded ? " ↑" : " ↓"}</span>
        </button>
      )}
      {subs.length > DESKTOP_VISIBLE && (
        <button type="button" className="catalog-sub-toggle"
          aria-expanded={desktopExpanded} aria-controls={id}
          onClick={() => setDesktopExpanded((value) => !value)}>
          {desktopExpanded ? "Згорнути підкатегорії" : `Показати всі підкатегорії (+${subs.length - DESKTOP_VISIBLE})`}
          <span aria-hidden="true">{desktopExpanded ? " ↑" : " ↓"}</span>
        </button>
      )}
    </nav>
  );
}
