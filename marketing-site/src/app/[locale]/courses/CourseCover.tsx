import { topicOf, type Topic } from "./course-catalog";

// The cover drawn for a course that has no uploaded image. The topic picks
// the motif and ground colour, the slug seeds the details, so every course
// gets its own cover and a new one needs no artwork. Decorative only.
//
// No hooks and no browser APIs: renders in server and client components.

const W = 400;
const H = 200;

const GROUND: Record<Topic | "general", string> = {
  foundations: "#171527", // ink-900
  building: "#115e59",    // teal-800
  data: "#e3ece8",        // pale teal-grey
  governance: "#2d2b43",  // ink-700
  general: "#134e4a",     // teal-900
};

// Call it inside the render that uses it: a generator handed in from outside
// would carry on from the last render and draw a different cover.
function seeded(s: string) {
  let h = 2166136261;
  for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0;
  return () => {
    h = (h + 0x6d2b79f5) >>> 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// Rounded so the server and the browser print the same attribute.
const r1 = (n: number) => Math.round(n * 10) / 10;

// A small neural network with one lit route through it.
function Network({ slug }: { slug: string }) {
  const rand = seeded(slug);
  const layers = Array.from({ length: 5 }, () => 2 + Math.floor(rand() * 4));
  const nodes = layers.map((count, l) =>
    Array.from({ length: count }, (_, i) => ({ x: 40 + l * 80, y: r1(H / 2 + (i - (count - 1) / 2) * 36) })),
  );
  const route = nodes.map((layer) => layer[Math.floor(rand() * layer.length)]);
  return (
    <>
      <g stroke="#5eead4" strokeOpacity="0.16">
        {nodes.slice(0, -1).flatMap((layer, l) =>
          layer.flatMap((a) => nodes[l + 1].map((b) => <line key={`${l}-${a.y}-${b.y}`} x1={a.x} y1={a.y} x2={b.x} y2={b.y} />)),
        )}
      </g>
      <polyline points={route.map((p) => `${p.x},${p.y}`).join(" ")} fill="none" stroke="#2dd4bf" strokeWidth="2.5" strokeLinejoin="round" />
      {nodes.flat().map((p) => {
        const lit = route.includes(p);
        return <circle key={`${p.x}-${p.y}`} cx={p.x} cy={p.y} r={lit ? 7 : 4.5} fill={lit ? "#5eead4" : "#55516f"} />;
      })}
    </>
  );
}

// Blocks stacked into a rising skyline.
function Blocks({ slug }: { slug: string }) {
  const rand = seeded(slug);
  const size = 25;
  const tones = ["#0f766e", "#0d9488", "#14b8a6", "#5eead4"];
  return (
    <>
      {Array.from({ length: W / size }, (_, x) => {
        const height = Math.max(1, Math.min(7, Math.round(1 + x * 0.32 + (rand() - 0.4) * 3)));
        return Array.from({ length: height }, (_, y) => (
          <rect
            key={`${x}-${y}`}
            x={x * size + 1.5}
            y={H - (y + 1) * size + 1.5}
            width={size - 3}
            height={size - 3}
            rx="3"
            fill={tones[Math.min(3, Math.floor(rand() * (y === height - 1 ? 4 : 2.4)))]}
          />
        ));
      })}
    </>
  );
}

// Bars with a trend line over them.
function Chart({ slug }: { slug: string }) {
  const rand = seeded(slug);
  let level = 34 + rand() * 30;
  const bars = Array.from({ length: 14 }, (_, i) => {
    level = Math.max(26, Math.min(150, level + (rand() - 0.4) * 44));
    return { x: 29 + i * 25, h: r1(level) };
  });
  const top = bars.reduce((best, b) => (b.h > best.h ? b : best));
  return (
    <>
      <g stroke="#0f766e" strokeOpacity="0.14">
        {[50, 90, 130].map((y) => <line key={y} x1="0" x2={W} y1={y} y2={y} />)}
      </g>
      {bars.map((b) => (
        <rect key={b.x} x={b.x} y={H - b.h} width="17" height={b.h} fill={b === top ? "#0f766e" : "#99cfc6"} />
      ))}
      <polyline
        points={bars.map((b) => `${b.x + 8.5},${r1(H - b.h - 20)}`).join(" ")}
        fill="none" stroke="#171527" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round"
      />
      <circle cx={top.x + 8.5} cy={r1(H - top.h - 20)} r="6" fill="#171527" />
    </>
  );
}

// Nested shields.
function Shields({ slug }: { slug: string }) {
  const rand = seeded(slug);
  const lit = 1 + Math.floor(rand() * 3);
  return (
    <>
      {[2.5, 2, 1.5, 1, 0.5].map((s, i) => (
        <path
          key={s}
          d="M0 -50 L44 -33 V2 C44 32 24 48 0 58 C-24 48 -44 32 -44 2 V-33 Z"
          transform={`translate(${W / 2} ${H / 2 - 2}) scale(${s})`}
          fill={s === 0.5 ? "#2dd4bf" : "none"}
          stroke={i === lit ? "#2dd4bf" : "#787498"}
          strokeOpacity={i === lit ? 1 : 0.55}
          strokeWidth={r1(2 / s)}
          strokeLinejoin="round"
        />
      ))}
    </>
  );
}

// Overlapping arcs, for a course whose topic isn't known.
function Arcs({ slug }: { slug: string }) {
  const rand = seeded(slug);
  const cx = r1(120 + rand() * 160);
  return (
    <g fill="none" stroke="#5eead4">
      {Array.from({ length: 7 }, (_, i) => (
        <circle key={i} cx={cx} cy={H} r={28 + i * 30} strokeOpacity={r1(0.9 - i * 0.12)} strokeWidth="2" />
      ))}
    </g>
  );
}

const MOTIF = { foundations: Network, building: Blocks, data: Chart, governance: Shields, general: Arcs };

export default function CourseCover({ slug, className }: { slug: string; className?: string }) {
  const kind = topicOf(slug) ?? "general";
  const Motif = MOTIF[kind];
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="xMidYMid slice" aria-hidden="true" className={className} style={{ background: GROUND[kind] }}>
      <Motif slug={slug} />
    </svg>
  );
}
