// PAII certification emblem: the signature mark at the top of a
// certification page (and in its sticky bar).
//
// It is drawn in code, so every certification gets one automatically.
// - The shape and colour say the level. Pre-certificate is a tile,
//   Foundation a hexagon, Advanced the PAII shield, Specialist an
//   octagon and Executive a seal.
// - The circuit-trace pattern is rotated by a hash of the acronym, so
//   certifications at the same level still look distinct.
// - The acronym sits on an outlined plate.
//
// No hooks and no browser APIs, so it renders in server and client
// components alike.

type Palette = { light: string; mid: string; dark: string; glow: string };

const PALETTES: Record<string, Palette> = {
  pre_certificate: { light: "#e2e8f0", mid: "#64748b", dark: "#0f172a", glow: "#94a3b8" },
  foundation:      { light: "#5eead4", mid: "#0d9488", dark: "#042f2e", glow: "#14b8a6" },
  advanced:        { light: "#7dd3fc", mid: "#0284c7", dark: "#082f49", glow: "#0ea5e9" },
  specialist:      { light: "#d8b4fe", mid: "#7c3aed", dark: "#2e1065", glow: "#8b5cf6" },
  executive:       { light: "#fde68a", mid: "#d97706", dark: "#451a03", glow: "#f59e0b" },
};

export function emblemPalette(level?: string): Palette {
  return PALETTES[level ?? ""] ?? PALETTES.foundation;
}

function polygon(sides: number, r: number, rotateDeg: number) {
  return Array.from({ length: sides }, (_, i) => {
    const a = ((rotateDeg + (360 / sides) * i) * Math.PI) / 180;
    return `${(200 + r * Math.cos(a)).toFixed(1)},${(200 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}

function seal(points: number, outer: number, inner: number) {
  return Array.from({ length: points * 2 }, (_, i) => {
    const r = i % 2 === 0 ? outer : inner;
    const a = ((-90 + (180 / points) * i) * Math.PI) / 180;
    return `${(200 + r * Math.cos(a)).toFixed(1)},${(200 + r * Math.sin(a)).toFixed(1)}`;
  }).join(" ");
}

const SHIELD = "M200 30 L350 86 V196 C350 288 288 348 200 376 C112 348 50 288 50 196 V86 Z";

// The level's outline as one SVG element. Polygons are stroked with their own
// fill (round joins) so the corners come out softly rounded.
function Shape({ level, ...props }: { level?: string } & React.SVGProps<SVGElement>) {
  const p = props as any;
  switch (level) {
    case "pre_certificate":
      return <rect x="48" y="48" width="304" height="304" rx="72" {...p} />;
    case "advanced":
      return <path d={SHIELD} strokeLinejoin="round" {...p} />;
    case "specialist":
      return <polygon points={polygon(8, 160, 22.5)} strokeLinejoin="round" {...p} />;
    case "executive":
      return <polygon points={seal(16, 176, 158)} strokeLinejoin="round" {...p} />;
    default:
      return <polygon points={polygon(6, 165, -90)} strokeLinejoin="round" {...p} />;
  }
}

// Orthogonal "circuit" traces with nodes, echoing the lines on TAVI and the
// PAII shield. Rotated per certification.
const TRACES = [
  "M40 262 H126 L156 232 H186",
  "M360 138 H276 L246 168 H214",
  "M118 70 V128 L150 160",
  "M284 330 V276 L254 246",
  "M70 150 H104 L124 130",
  "M330 250 H300 L282 268",
];
const NODES: [number, number][] = [
  [186, 232], [214, 168], [150, 160], [254, 246], [124, 130], [282, 268],
];

function hash(s: string) {
  let h = 0;
  for (const c of s) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return h;
}

export default function CertEmblem({
  acronym,
  level,
  className,
  title,
}: {
  acronym: string;
  level?: string;
  className?: string;
  /** Accessible name; defaults to the acronym. Pass "" to hide it from screen readers. */
  title?: string;
}) {
  const pal = emblemPalette(level);
  const label = (acronym || "PAII").trim();
  const id = `ce-${(level ?? "x").replace(/\W/g, "")}-${label.replace(/\W/g, "")}`;
  const rotation = (hash(label) % 4) * 90;

  // Plate sized to the acronym (a heavy sans averages ~0.62em per glyph).
  const fontSize = label.length > 6 ? 40 : label.length > 4 ? 48 : 56;
  const plateW = Math.min(300, Math.max(150, label.length * fontSize * 0.66 + 64));
  const plateH = fontSize + 44;
  const hidden = title === "";

  return (
    <svg
      viewBox="0 0 400 400"
      className={className}
      role={hidden ? undefined : "img"}
      aria-hidden={hidden || undefined}
      aria-label={hidden ? undefined : (title ?? label)}
    >
      <defs>
        <linearGradient id={`${id}-body`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={pal.light} />
          <stop offset="0.45" stopColor={pal.mid} />
          <stop offset="1" stopColor={pal.dark} />
        </linearGradient>
        <radialGradient id={`${id}-shine`} cx="0.3" cy="0.22" r="0.65">
          <stop offset="0" stopColor="#fff" stopOpacity="0.38" />
          <stop offset="0.55" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={`${id}-edge`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.5" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#fff" stopOpacity="0.25" />
        </linearGradient>
        <clipPath id={`${id}-clip`}>
          <Shape level={level} fill="#000" stroke="#000" strokeWidth={26} />
        </clipPath>
        <filter id={`${id}-grain`} x="0" y="0" width="100%" height="100%">
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves="2" stitchTiles="stitch" />
          <feColorMatrix type="saturate" values="0" />
        </filter>
        <filter id={`${id}-shadow`} x="-20%" y="-20%" width="140%" height="140%">
          <feDropShadow dx="0" dy="18" stdDeviation="18" floodColor={pal.dark} floodOpacity="0.55" />
        </filter>
      </defs>

      {/* Body */}
      <g filter={`url(#${id}-shadow)`}>
        <Shape level={level} fill={`url(#${id}-body)`} stroke={`url(#${id}-body)`} strokeWidth={26} />
      </g>

      <g clipPath={`url(#${id}-clip)`}>
        {/* Texture, light and circuitry, all kept inside the shape */}
        <rect width="400" height="400" filter={`url(#${id}-grain)`} opacity="0.13" style={{ mixBlendMode: "overlay" }} />
        <rect width="400" height="400" fill={`url(#${id}-shine)`} />
        <g transform={`rotate(${rotation} 200 200)`} stroke="#fff" strokeOpacity="0.2" strokeWidth="2.5" fill="none" strokeLinecap="round" strokeLinejoin="round">
          {TRACES.map((d) => <path key={d} d={d} />)}
          {NODES.map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r="5" fill="#fff" fillOpacity="0.35" stroke="none" />)}
        </g>
      </g>

      {/* Bevel: a fine inner outline and a lit outer edge */}
      <g transform="translate(200 200) scale(0.86) translate(-200 -200)">
        <Shape level={level} fill="none" stroke="#fff" strokeOpacity="0.22" strokeWidth={2.5} />
      </g>
      <Shape level={level} fill="none" stroke={`url(#${id}-edge)`} strokeWidth={3} />

      {/* Institute mark */}
      <text
        x="200" y={200 - plateH / 2 - 26}
        textAnchor="middle"
        fill="#fff" fillOpacity="0.75"
        fontSize="17" fontWeight="700" letterSpacing="6"
        style={{ fontFamily: "var(--font-jakarta), system-ui, sans-serif" }}
      >
        PAII
      </text>

      {/* Acronym plate */}
      <rect
        x={200 - plateW / 2} y={200 - plateH / 2}
        width={plateW} height={plateH} rx="18"
        fill={pal.dark} fillOpacity="0.28"
        stroke="#fff" strokeWidth="6"
      />
      <text
        x="200" y="200"
        dominantBaseline="central" textAnchor="middle"
        fill="#fff" fontSize={fontSize} fontWeight="800" letterSpacing="1"
        style={{ fontFamily: "var(--font-jakarta), system-ui, sans-serif" }}
      >
        {label}
      </text>
    </svg>
  );
}
