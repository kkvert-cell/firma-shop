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
  frost: "Зима надихає на нові ідеї. Інструменти для ваших проєктів — у Firma SHOP.",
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
