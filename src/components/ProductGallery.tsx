"use client";

import { useEffect, useRef, useState } from "react";
import { thumb } from "@/lib/image";
import SmartImage from "./SmartImage";

export default function ProductGallery({ images, name }: { images: string[]; name: string }) {
  const [selected, setSelected] = useState(0);
  const [zoomOpen, setZoomOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);
  const i = Math.min(selected, Math.max(0, images.length - 1));
  const count = images.length;

  // The native dialog handles Escape; arrow keys navigate photographs
  // without requiring the shopper to click tiny thumbnail controls.
  useEffect(() => {
    if (!zoomOpen || count < 2) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
      event.preventDefault();
      const offset = event.key === "ArrowRight" ? 1 : -1;
      setSelected((current) => (current + offset + count) % count);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [zoomOpen, count]);

  const move = (direction: number) => {
    setSelected((current) => (current + direction + images.length) % images.length);
  };
  const openZoom = () => {
    if (!dialogRef.current?.open) {
      setZoomOpen(true);
      dialogRef.current?.showModal();
    }
  };
  const closeZoom = () => dialogRef.current?.close();

  if (images.length === 0) {
    return <div className="gallery-main gallery-empty"><span className="no-photo">Немає фото</span></div>;
  }

  return (
    <div className="gallery pdp-gallery">
      <div className="gallery-main">
        <button type="button" className="gallery-main-zoom" onClick={openZoom} aria-label={`Збільшити фото товару: ${name}`}>
          <SmartImage key={images[i]} src={thumb(images[i], 720)} fallback={images[i]} alt={name} loading="eager" fetchPriority="high" />
          <span className="gallery-expand" aria-hidden="true">⤢ Збільшити фото</span>
        </button>
        {count > 1 && (
          <>
            <button type="button" className="gallery-arrow gallery-arrow-prev" onClick={() => move(-1)} aria-label="Попереднє фото">‹</button>
            <button type="button" className="gallery-arrow gallery-arrow-next" onClick={() => move(1)} aria-label="Наступне фото">›</button>
            <span className="gallery-counter" aria-live="polite">Фото {i + 1} / {count}</span>
          </>
        )}
      </div>
      {count > 1 && (
        <div className="gallery-thumbs" aria-label="Мініатюри товару">
          {images.map((src, n) => (
            <button
              key={`${src}-${n}`}
              type="button"
              className={n === i ? "active" : undefined}
              onClick={() => setSelected(n)}
              aria-label={`Фото ${n + 1} з ${count}`}
              aria-pressed={n === i}
            >
              <SmartImage src={thumb(src, 120)} fallback={src} alt="" />
            </button>
          ))}
        </div>
      )}
      <dialog ref={dialogRef} className="gallery-lightbox" aria-label={`Перегляд фотографій: ${name}`} onClose={() => setZoomOpen(false)} onClick={(event) => { if (event.target === event.currentTarget) closeZoom(); }}>
        {zoomOpen && (
          <div className="gallery-lightbox-body">
            <button type="button" className="gallery-lightbox-close" onClick={closeZoom} aria-label="Закрити перегляд фото">✕</button>
            <SmartImage key={images[i]} src={thumb(images[i], 1400)} fallback={images[i]} alt={name} loading="eager" />
            {count > 1 && (
              <div className="gallery-lightbox-controls">
                <button type="button" onClick={() => move(-1)} aria-label="Попереднє фото">←</button>
                <span aria-live="polite">{i + 1} / {count}</span>
                <button type="button" onClick={() => move(1)} aria-label="Наступне фото">→</button>
              </div>
            )}
          </div>
        )}
      </dialog>
    </div>
  );
}
