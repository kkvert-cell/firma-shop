"use client";

import { useState } from "react";
import Link from "next/link";
import SmartImage from "./SmartImage";
import { thumb } from "@/lib/image";
import type { SubCategory } from "@/lib/catalog";

const INITIAL_DESKTOP_ITEMS = 8;

// Desktop: keep products near the top by showing eight entry points, with an
// explicit expand button. Mobile/tablet: all groups remain visible as before.
// The "hidden" class is only applied in a desktop media query, so the links
// remain usable on smaller devices and without JS hydration.
export default function CategorySubcategories({ subs }: { subs: SubCategory[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <section className="catalog-subnav" aria-label="Підкатегорії">
      <div className="catalog-subnav-heading">
        <h2>Підкатегорії</h2>
        <span>{subs.length} напрямів</span>
      </div>
      <nav className={`sub-tiles catalog-sub-tiles${expanded ? " is-expanded" : ""}`} aria-label="Підгрупи">
        {subs.map((s, i) => (
          <Link key={s.id} href={`/catalog/${s.slug}`} className={`sub-tile${i >= INITIAL_DESKTOP_ITEMS ? " catalog-sub-extra" : ""}`}>
            <span className="sub-tile-img">{s.image ? <SmartImage src={thumb(s.image, 120)} fallback={s.image} alt="" /> : null}</span>
            <span className="sub-tile-name">{s.name}</span>
            <span className="sub-tile-n">{s.n}</span>
          </Link>
        ))}
      </nav>
      {subs.length > INITIAL_DESKTOP_ITEMS && (
        <button type="button" className="catalog-sub-toggle" aria-expanded={expanded} onClick={() => setExpanded((open) => !open)}>
          {expanded ? "Згорнути підкатегорії" : `Показати всі підкатегорії (+${subs.length - INITIAL_DESKTOP_ITEMS})`}
          <span aria-hidden="true">{expanded ? " ↑" : " ↓"}</span>
        </button>
      )}
    </section>
  );
}
