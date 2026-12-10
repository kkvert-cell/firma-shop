"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Temporary design comparison UI. Do not merge this switcher into the live store.
type Variant = "original" | "frost" | "pine" | "lights";
const OPTIONS: { id: Variant; title: string; symbol: string }[] = [
  { id: "original", title: "Без декору", symbol: "◯" },
  { id: "frost", title: "Срібний іній", symbol: "❄" },
  { id: "pine", title: "Хвоя і золото", symbol: "✦" },
  { id: "lights", title: "Святкові вогники", symbol: "★" },
];
const MESSAGES: Record<Exclude<Variant, "original">, string> = {
  frost: "Святкового настрою та натхнення у новому році! ❄ Firma SHOP поруч із вашими ідеями.",
  pine: "З прийдешніми святами! Нехай у новому році здійснюються всі задуми.",
  lights: "Новий рік — нові ідеї. Знаходьте потрібні інструменти у Firma SHOP.",
};
const STORE_KEY = "firma-holiday-preview-2026";
function valid(value: string | null): value is Variant {
  return OPTIONS.some(option => option.id === value);
}
function apply(value: Variant) {
  if (value === "original") delete document.documentElement.dataset.holidayTheme;
  else document.documentElement.dataset.holidayTheme = value;
}
export default function HolidayPreview() {
  const [variant, setVariant] = useState<Variant>("frost");
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("holiday");
    let remembered: string | null = null;
    try { remembered = window.sessionStorage.getItem(STORE_KEY); } catch {}
    const selected = valid(requested) ? requested : valid(remembered) ? remembered : "frost";
    apply(selected);
    setVariant(selected);
    setReady(true);
    // This feature belongs to a test branch, not the production storefront.
    return () => { delete document.documentElement.dataset.holidayTheme; };
  }, []);

  function select(next: Variant) {
    setVariant(next);
    apply(next);
    try { window.sessionStorage.setItem(STORE_KEY, next); } catch {}
    const url = new URL(window.location.href);
    url.searchParams.set("holiday", next);
    window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
  }

  return (
    <div className="holiday-preview-shell" data-holiday-selected={variant} data-holiday-ready={ready}>
      {variant !== "original" && (
        <div className="holiday-ribbon" aria-label="Святкове оформлення">
          {variant === "frost" && (
            <svg className="frost-ribbon-garland" viewBox="0 0 1200 50" preserveAspectRatio="none" aria-hidden="true" focusable="false">
              <path d="M-30 1 Q 120 44 260 5 T 560 5 T 860 5 T 1230 2" fill="none" stroke="#B9DDEB" strokeWidth="2" opacity=".65" />
              {Array.from({length: 16}, (_, i) => { const x = 24 + i * 78; const y = 12 + 12 * Math.sin((i / 15) * Math.PI * 6); return <g key={i}><path d={`M${x} ${y-7}v6`} stroke="#D9EFF5" strokeWidth="1.3" /><circle cx={x} cy={y} r="3.8" fill={i % 3 === 0 ? "#F3FBFF" : i % 3 === 1 ? "#B1E5F2" : "#D8EAFB"} /><circle cx={x} cy={y} r="7.5" fill="#CDEFF8" opacity=".13" /></g>; })}
            </svg>
          )}
          {variant === "frost" && <span className="frost-ribbon-badge" aria-hidden="true">❄ ЗИМОВІ СВЯТА</span>}
          <span className="holiday-ribbon-mark" aria-hidden="true">{OPTIONS.find(o => o.id === variant)?.symbol}</span>
          <p>{MESSAGES[variant]}</p>
          <Link href="/catalog">До каталогу <span aria-hidden="true">→</span></Link>
          <span className="holiday-ribbon-sparkles" aria-hidden="true">✧ ❄ ✧</span>
        </div>
      )}
      <div className="holiday-preview-toolbar" role="group" aria-label="Виберіть новорічне оформлення">
        <span className="holiday-preview-caption">Порівняння дизайнів <small>Лише тестовий сайт</small></span>
        <div className="holiday-preview-options">
          {OPTIONS.map(option => (
            <button
              key={option.id}
              type="button"
              className="holiday-preview-choice"
              aria-pressed={variant === option.id}
              onClick={() => select(option.id)}
            >
              <span aria-hidden="true">{option.symbol}</span> {option.title}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
