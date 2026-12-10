type Props = { side: "left" | "right" };

// A recognizable winter ornament, not a wireframe approximation of fir
// needles. Inline SVG stays sharp at small screens and creates no requests.
export default function FrostFooterOrnament({ side }: Props) {
  const metalId = `frost-footer-metal-${side}`;
  const glowId = `frost-footer-glow-${side}`;
  return (
    <svg
      className={`frost-footer-ornament frost-footer-ornament-${side}`}
      viewBox="0 0 164 100"
      fill="none"
      aria-hidden="true"
      focusable="false"
    >
      <defs>
        <linearGradient id={metalId} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#FFFFFF" />
          <stop offset=".30" stopColor="#DDF2FA" />
          <stop offset=".68" stopColor="#8EBDD1" />
          <stop offset="1" stopColor="#ECF9FE" />
        </linearGradient>
        <radialGradient id={glowId} cx=".3" cy=".25" r=".8">
          <stop offset="0" stopColor="#FFFFFF" stopOpacity=".95" />
          <stop offset=".58" stopColor="#E4F6FC" stopOpacity=".75" />
          <stop offset="1" stopColor="#AFD8E8" stopOpacity=".2" />
        </radialGradient>
      </defs>
      {/* Icy six-armed snowflake with regular forks, clear at phone sizes. */}
      <circle cx="47" cy="54" r="35" fill={`url(#${glowId})`} opacity=".4" />
      <g transform="translate(47 54)" stroke="#6EABC3" strokeLinecap="round" strokeLinejoin="round">
        {Array.from({ length: 6 }, (_, i) => (
          <g key={i} transform={`rotate(${i * 60})`}>
            <path d="M0 0V-27 M0 -19L-6 -24 M0 -19L6 -24 M0 -10L-4 -14 M0 -10L4 -14"
              strokeWidth="2" />
          </g>
        ))}
        <circle r="4" fill="#EDF9FE" stroke="#9BCBDD" strokeWidth="1.5" />
      </g>
      {/* A suspended, unmistakable silver Christmas bauble. */}
      <path d="M119 0V27" stroke="#A1C9D8" strokeWidth="1.7" strokeLinecap="round" />
      <path d="M114 27C114 19 124 19 124 27" stroke="#87B4C7" strokeWidth="1.7" />
      <rect x="113" y="26" width="12" height="7" rx="2" fill="#BDDCE9" stroke="#88B7C9" strokeWidth="1" />
      <circle cx="119" cy="54" r="21" fill={`url(#${metalId})`} stroke="#F5FCFF" strokeWidth="1.7" />
      <path d="M106 49C109 40 114 38 120 38" stroke="#FFFFFF" strokeWidth="3.7" strokeLinecap="round" opacity=".95" />
      <path d="M132 63C129 69 123 72 117 73" stroke="#558CA6" strokeWidth="1.5" strokeLinecap="round" opacity=".5" />
      {/* Small glints, no needles or diagonal stitched lines. */}
      <g stroke="#8DBDD1" strokeWidth="1.7" strokeLinecap="round">
        <path d="M151 18V30 M145 24H157" />
        <path d="M80 6V14 M76 10H84" />
        <path d="M90 85V93 M86 89H94" />
      </g>
      <circle cx="152" cy="64" r="2.5" fill="#B3D6E5" />
      <circle cx="24" cy="9" r="2" fill="#B3D6E5" />
    </svg>
  );
}
