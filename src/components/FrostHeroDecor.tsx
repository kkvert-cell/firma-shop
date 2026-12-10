// Seasonal illustration is SVG rendered by React, with no image downloads or JS
// animation. It is exclusively visible for the selected frost theme.
const SNOW = [
  [38,52,1.2], [88,138,0.7], [122,57,0.75], [188,116,1.05],
  [208,30,0.6], [260,245,0.8], [276,34,0.95], [351,217,0.6],
  [411,181,0.8], [73,260,0.7], [151,253,0.6], [318,284,0.85],
] as const;

function SnowCrystal({ x, y, scale }: { x: number; y: number; scale: number }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${scale})`} stroke="#E9F9FF" strokeLinecap="round" strokeWidth="1.75" fill="none">
      <path d="M-10 0H10M0-10V10M-7-7L7 7M-7 7L7-7" />
      <path d="M-6-3l-3 3 3 3M6-3l3 3-3 3M-3-6l3-3 3 3M-3 6l3 3 3-3" strokeWidth="1.2" opacity=".85" />
    </g>
  );
}

function FirBough({ x, y, angle, length = 120 }: { x: number; y: number; angle: number; length?: number }) {
  const needles = Array.from({ length: 17 }, (_, i) => {
    const t = (i + 1) / 18;
    const dx = length * t;
    const lengthAt = (1 - t * .72) * 27;
    return { x: dx, spread: lengthAt, t };
  });
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle})`}>
      <path d={`M0 0 Q${length * .5} -3 ${length} 0`} fill="none" stroke="#4F857E" strokeWidth="3" strokeLinecap="round" />
      <g stroke="#5E9C93" strokeWidth="2.7" strokeLinecap="round">
        {needles.map((n, i) => (
          <g key={i}>
            <path d={`M${n.x} 0 l${n.spread * .33} -${n.spread}`} />
            <path d={`M${n.x} 0 l${n.spread * .48} ${n.spread * .82}`} />
          </g>
        ))}
      </g>
      <g stroke="#C5F0EE" strokeWidth="1.5" strokeLinecap="round" opacity=".78">
        {needles.filter((_, i) => i % 2 === 0).map((n, i) => (
          <g key={i}>
            <path d={`M${n.x + n.spread * .19} -${n.spread * .4} l${n.spread * .16} -${n.spread * .6}`} />
            <path d={`M${n.x + n.spread * .29} ${n.spread * .35} l${n.spread * .19} ${n.spread * .46}`} />
          </g>
        ))}
      </g>
    </g>
  );
}

export default function FrostHeroDecor() {
  return (
    <div className="frost-hero-scene" aria-hidden="true">
      <svg viewBox="0 0 460 330" role="presentation" focusable="false" preserveAspectRatio="xMaxYMin meet">
        <defs>
          <linearGradient id="frost-silver-ball" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0" stopColor="#FFFFFF" />
            <stop offset=".40" stopColor="#E6F5FF" />
            <stop offset=".75" stopColor="#9ABDD1" />
            <stop offset="1" stopColor="#EFFBFF" />
          </linearGradient>
          <radialGradient id="frost-ice-ball">
            <stop offset="0" stopColor="#CFF9FF" />
            <stop offset=".63" stopColor="#76B4D1" />
            <stop offset="1" stopColor="#376F97" />
          </radialGradient>
        </defs>
        <g className="frost-hero-snow" opacity=".74">
          {SNOW.map(([x, y, scale], i) => <SnowCrystal key={i} x={x} y={y} scale={scale} />)}
        </g>
        <g opacity=".9">
          <FirBough x={475} y={-8} angle={152} length={182} />
          <FirBough x={465} y={-5} angle={170} length={180} />
          <FirBough x={460} y={4} angle={127} length={164} />
          <FirBough x={456} y={8} angle={107} length={155} />
          <FirBough x={465} y={-3} angle={191} length={148} />
          <FirBough x={448} y={27} angle={148} length={139} />
          <FirBough x={442} y={36} angle={114} length={126} />
        </g>
        <g stroke="#E7F7FF" strokeWidth="1.5" opacity=".9">
          <path d="M327 48V135M406 34V103M366 39V174" />
        </g>
        <g>
          <circle cx="327" cy="153" r="19" fill="url(#frost-silver-ball)" stroke="#EAF9FF" strokeWidth="1.6" />
          <rect x="322" y="132" width="10" height="6" rx="2" fill="#CADFEA" />
          <path d="M316 150A13 13 0 0 1 326 139" stroke="#fff" strokeWidth="3" strokeLinecap="round" opacity=".9" />
          <circle cx="406" cy="118" r="15" fill="url(#frost-ice-ball)" stroke="#C5E6F3" strokeWidth="1.6" />
          <rect x="401" y="101" width="10" height="6" rx="2" fill="#B7DBEA" />
          <path d="M398 114a10 10 0 0 1 7-6" stroke="#fff" strokeWidth="2.3" strokeLinecap="round" opacity=".8" />
          <circle cx="366" cy="186" r="13" fill="url(#frost-silver-ball)" stroke="#E8F9FF" strokeWidth="1.3" />
          <rect x="362" y="170" width="8" height="5" rx="2" fill="#BCD4DF" />
          <path d="M361 183a8 8 0 0 1 6-6" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" opacity=".85" />
        </g>
        <g transform="translate(293 245)" opacity=".95">
          <rect x="0" y="23" width="65" height="47" rx="8" fill="#88B8D0" stroke="#D7F4FF" strokeWidth="1.3" />
          <path d="M29 23h10v47H29z" fill="#D5F2FF" opacity=".92" />
          <rect x="-3" y="20" width="71" height="11" rx="4" fill="#ACD8E9" />
          <path d="M34 20c-24-22-32 8 0 0 26-24 33 6 0 0" fill="none" stroke="#E9F8FD" strokeWidth="3.3" strokeLinecap="round" />
          <rect x="61" y="42" width="46" height="34" rx="7" fill="#D5EDF7" stroke="#ECFAFF" />
          <path d="M81 42h7v34h-7z" fill="#87B8D1" />
          <rect x="58" y="39" width="52" height="9" rx="3" fill="#F7FEFF" />
        </g>
        <path d="M60 312C170 291 277 303 442 313" stroke="#D3EFFA" strokeWidth="2" opacity=".35" fill="none" />
      </svg>
    </div>
  );
}
