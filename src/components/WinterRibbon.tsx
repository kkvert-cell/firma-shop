import Link from "next/link";

// Production-only seasonal ribbon: server rendered, no client selector or
// sessionStorage. The rest of the storefront retains its original interactions.
export default function WinterRibbon() {
  return (
    <div className="holiday-ribbon" aria-label="Святкове оформлення">
      <svg className="frost-ribbon-garland" viewBox="0 0 1200 50" preserveAspectRatio="none" aria-hidden="true" focusable="false">
        <path d="M-30 1 Q 120 44 260 5 T 560 5 T 860 5 T 1230 2" fill="none" stroke="#B9DDEB" strokeWidth="2" opacity=".65" />
        {Array.from({length: 16}, (_, i) => {
          const x = 24 + i * 78;
          const y = 12 + 12 * Math.sin((i / 15) * Math.PI * 6);
          return <g key={i}>
            <path d={`M${x} ${y-7}v6`} stroke="#D9EFF5" strokeWidth="1.3" />
            <circle cx={x} cy={y} r="3.8" fill={i % 3 === 0 ? "#F3FBFF" : i % 3 === 1 ? "#B1E5F2" : "#D8EAFB"} />
            <circle cx={x} cy={y} r="7.5" fill="#CDEFF8" opacity=".13" />
          </g>;
        })}
      </svg>
      <span className="frost-ribbon-badge" aria-hidden="true">❄ ЗИМОВІ СВЯТА</span>
      <span className="holiday-ribbon-mark" aria-hidden="true">❄</span>
      <p>Святкового настрою та натхнення у новому році! ❄ Firma SHOP поруч із вашими ідеями.</p>
      <Link href="/catalog">До каталогу <span aria-hidden="true">→</span></Link>
      <span className="holiday-ribbon-sparkles" aria-hidden="true">✧ ❄ ✧</span>
    </div>
  );
}
