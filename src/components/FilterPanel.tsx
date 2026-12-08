"use client";

import { useId, useState } from "react";

// На телефоне фильтры прячутся за кнопкой, на компьютере всегда на виду (это решает CSS).
export default function FilterPanel({ children, activeCount }: { children: React.ReactNode; activeCount: number }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  return (
    <div className="filters-panel">
      <button type="button" className="filter-toggle" onClick={() => setOpen((value) => !value)} aria-controls={panelId} aria-expanded={open}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
          <path d="M4 6h16M4 12h16M4 18h16" />
          <circle cx="9" cy="6" r="2.5" fill="white" />
          <circle cx="16" cy="12" r="2.5" fill="white" />
          <circle cx="11" cy="18" r="2.5" fill="white" />
        </svg>
        <span>Фільтри{activeCount > 0 ? ` (${activeCount})` : ""}</span>
        <span className="filter-toggle-chevron" aria-hidden="true">⌄</span>
      </button>
      <div id={panelId} className={`filters-body${open ? " open" : ""}`}>{children}</div>
    </div>
  );
}
