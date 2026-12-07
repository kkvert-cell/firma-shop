"use client";

import { useState } from "react";
import Link from "next/link";
import SmartImage from "./SmartImage";
import { thumb } from "@/lib/image";
import type { SubCategory } from "@/lib/catalog";

const MOBILE_VISIBLE = 6;

// All subcategory links remain server-rendered; only mobile visibility changes.
export default function SubcategoryTiles({ subs }: { subs: SubCategory[] }) {
  const [expanded, setExpanded] = useState(false);
  return (
    <nav className={"category-subnav" + (expanded ? " is-expanded" : "")} aria-label="Підгрупи">
      <div className="sub-tiles" id="category-subcategory-list">
        {subs.map((s) => (
          <Link key={s.id} href={"/catalog/" + s.slug} className="sub-tile">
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
          aria-expanded={expanded} aria-controls="category-subcategory-list"
          onClick={() => setExpanded((value) => !value)}>
          {expanded ? "Згорнути підкатегорії" : "Показати всі підкатегорії (" + subs.length + ")"}
          <span aria-hidden="true">{expanded ? " ↑" : " ↓"}</span>
        </button>
      )}
    </nav>
  );
}
