import Link from "@/components/LocaleLink";
import { ChevronRight } from "lucide-react";

export interface BreadcrumbItem {
  label: string;
  href?: string;
}

// Matches the inline pattern institutions/page.tsx and institutions/apply/page.tsx
// already shipped with — white/60 on the dark hero background, current page
// in solid white, every earlier segment a clickable link back up the trail.
// `light` is for the handful of pages with no dark hero at all (e.g. terms,
// a CMS page with hero_enabled off) that render straight onto a white
// background instead.
export default function Breadcrumbs({ items, variant = "dark" }: { items: BreadcrumbItem[]; variant?: "dark" | "light" }) {
  const muted = variant === "dark" ? "text-white/60" : "text-ink-900/50";
  const current = variant === "dark" ? "text-white" : "text-ink-900";
  const hover = variant === "dark" ? "hover:text-white" : "hover:text-ink-900";

  return (
    <div className={`flex items-center gap-2 ${muted} text-xs font-semibold mb-5 flex-wrap`}>
      {items.map((item, i) => {
        const isLast = i === items.length - 1;
        return (
          <span key={i} className="flex items-center gap-2">
            {i > 0 && <ChevronRight size={12} className="rtl:-scale-x-100" />}
            {item.href && !isLast ? (
              <Link href={item.href} className={`${hover} transition-colors`}>{item.label}</Link>
            ) : (
              <span className={isLast ? current : undefined}>{item.label}</span>
            )}
          </span>
        );
      })}
    </div>
  );
}
