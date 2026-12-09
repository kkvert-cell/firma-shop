"use client";
import { useEffect, useRef, useState } from "react";

// Keep the <img> in place: card and gallery CSS depend on direct-child img.
// Up to three native browser requests: thumbnail -> original -> local SVG.
const LOCAL_PLACEHOLDER = "/image-placeholder.svg";
type Attempt = "thumbnail" | "original" | "placeholder";
type ImageState = { key: string; attempt: Attempt; loaded: boolean };

export default function SmartImage({
  src, fallback, alt, loading = "lazy", fetchPriority, className,
}: {
  src: string;
  fallback: string;
  alt: string;
  loading?: "lazy" | "eager";
  fetchPriority?: "high" | "low" | "auto";
  className?: string;
}) {
  const ref = useRef<HTMLImageElement>(null);
  const key = src + "\\n" + fallback;
  const [state, setState] = useState<ImageState>(() => ({
    key, attempt: "thumbnail", loaded: false,
  }));
  // A reused component should not inherit a previous product's failure.
  const active = state.key === key
    ? state
    : { key, attempt: "thumbnail" as const, loaded: false };
  const url = active.attempt === "thumbnail" ? src
    : active.attempt === "original" ? fallback : LOCAL_PLACEHOLDER;

  const advance = () => {
    setState(prev => {
      const attempt = prev.key === key ? prev.attempt : "thumbnail";
      if (attempt === "placeholder") return prev;
      return {
        key,
        attempt: attempt === "thumbnail" && fallback && fallback !== src
          ? "original" : "placeholder",
        loaded: false,
      };
    });
  };

  // Load/error may occur before hydration. Do not force any lazy images to
  // download; only inspect those whose browser loading has already finished.
  useEffect(() => {
    const el = ref.current;
    if (!el || !el.complete) return;
    if (el.naturalWidth === 0) {
      advance();
    } else {
      setState(prev => prev.key === key && prev.loaded
        ? prev
        : { key, attempt: prev.key === key ? prev.attempt : "thumbnail", loaded: true });
    }
    // Initial URL check only; subsequent requests use onLoad/onError.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      ref={ref}
      src={url}
      alt={alt}
      loading={loading}
      fetchPriority={fetchPriority}
      decoding="async"
      className={["smart-image", className].filter(Boolean).join(" ")}
      data-image-state={active.loaded ? "loaded" : "pending"}
      data-image-source={active.attempt}
      onLoad={() => setState(prev => ({
        key,
        attempt: prev.key === key ? prev.attempt : "thumbnail",
        loaded: true,
      }))}
      onError={advance}
    />
  );
}
