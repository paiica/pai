import type { ReactNode } from "react";

/**
 * Renders a plain-text description that uses line breaks for structure —
 * the way certification long descriptions are written in admin:
 *
 *   Overview
 *   The Certified AI Professional (CAIP) is …
 *   What you will learn
 *   • Core AI concepts …
 *   1. Foundations of AI Concepts and Applications
 *
 * Short lines without ending punctuation become subheadings, "•" / "-" lines
 * become a bulleted list, "1." lines a numbered list, everything else a
 * paragraph. Text with no line breaks renders as one paragraph, exactly as
 * before. Output is plain React text (no HTML injection).
 */
type Block =
  | { kind: "heading"; text: string }
  | { kind: "para"; text: string }
  | { kind: "ul"; items: string[] }
  | { kind: "ol"; items: string[] };

const BULLET = /^\s*[•\-–*]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;

function isHeading(line: string, next: string | undefined): boolean {
  const l = line.trim();
  if (!l || l.length > 48) return false;
  if (BULLET.test(l) || NUMBERED.test(l)) return false;
  if (/[.:;,!?)]$/.test(l)) return false;
  // A heading introduces something: the next line must exist.
  return next !== undefined && next.trim().length > 0;
}

export function parseDescription(text: string): Block[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const blocks: Block[] = [];
  for (let i = 0; i < lines.length; i++) {
    const raw = lines[i];
    const line = raw.trim();
    if (!line) continue;
    const last = blocks[blocks.length - 1];
    if (BULLET.test(line)) {
      const item = line.replace(BULLET, "");
      if (last?.kind === "ul") last.items.push(item);
      else blocks.push({ kind: "ul", items: [item] });
    } else if (NUMBERED.test(line)) {
      const item = line.replace(NUMBERED, "");
      if (last?.kind === "ol") last.items.push(item);
      else blocks.push({ kind: "ol", items: [item] });
    } else if (lines.length > 1 && isHeading(line, lines.slice(i + 1).find((n) => n.trim()))) {
      blocks.push({ kind: "heading", text: line });
    } else {
      blocks.push({ kind: "para", text: line });
    }
  }
  return blocks;
}

export default function FormattedDescription({
  text,
  className = "",
}: {
  text: string | null | undefined;
  className?: string;
}) {
  if (!text) return null;
  const blocks = parseDescription(text);
  if (blocks.length <= 1 && blocks[0]?.kind !== "ul" && blocks[0]?.kind !== "ol") {
    return <p className={className}>{text.trim()}</p>;
  }
  const out: ReactNode[] = blocks.map((b, i) => {
    switch (b.kind) {
      case "heading":
        return (
          <h2 key={i} className="font-display font-bold text-base sm:text-lg mt-5 first:mt-0 mb-1.5">
            {b.text}
          </h2>
        );
      case "ul":
        return (
          <ul key={i} className="list-disc ps-6 space-y-1 mb-3">
            {b.items.map((it, j) => <li key={j}>{it}</li>)}
          </ul>
        );
      case "ol":
        return (
          <ol key={i} className="list-decimal ps-6 space-y-1 mb-3">
            {b.items.map((it, j) => <li key={j}>{it}</li>)}
          </ol>
        );
      default:
        return <p key={i} className="mb-3">{b.text}</p>;
    }
  });
  return <div className={className}>{out}</div>;
}
