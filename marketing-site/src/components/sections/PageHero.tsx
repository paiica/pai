import Link from "@/components/LocaleLink";
import { cn } from "@/lib/utils";
import Breadcrumbs, { type BreadcrumbItem } from "@/components/layout/Breadcrumbs";

export type PageHeroProps = {
  hero_badge?: string;
  hero_headline?: string;
  hero_subheadline?: string;
  hero_align?: string;
  hero_image_url?: string;
  hero_image_position?: string;
  hero_image_zoom?: number;
  hero_overlay?: boolean;
  hero_cta_label?: string;
  hero_cta_href?: string;
  // Not a CMS field — passed by the page itself (its own title, known
  // server-side regardless of what the CMS row has filled in), so it
  // still renders even when hero_headline/hero_image_url are both empty.
  breadcrumb?: BreadcrumbItem[];
  // Also not a CMS field — a hardcoded page passing a real photo (rather
  // than a CMS-uploaded one) needs somewhere to put its license attribution.
  hero_image_credit?: { author: string; sourceUrl: string };
  // Also not a CMS field — a second, outline-style button next to the
  // primary one (e.g. "sign in" alongside "apply") for pages that need two
  // hero actions instead of one.
  hero_secondary_cta_label?: string;
  hero_secondary_cta_href?: string;
};

const ALIGN_CLASSES: Record<string, string> = {
  left: "text-left mr-auto",
  center: "text-center mx-auto",
  right: "text-right ml-auto",
};

// Single-image hero, shared by every marketing page's CMS-controlled hero
// (the homepage keeps its own carousel/video/stats HeroSection, this is the
// simpler interior-page version). Falls back to the same bg-hero-dark
// gradient every hardcoded page hero already used when no image is set, so
// pages that opt in without uploading an image look consistent with the rest
// of the site by default.
export default function PageHero({
  hero_badge, hero_headline, hero_subheadline, hero_align = "center",
  hero_image_url, hero_image_position, hero_image_zoom, hero_overlay,
  hero_cta_label, hero_cta_href, breadcrumb, hero_image_credit,
  hero_secondary_cta_label, hero_secondary_cta_href,
}: PageHeroProps) {
  const hasHero = !!(hero_headline?.trim() || hero_image_url?.trim());
  if (!hasHero && !breadcrumb?.length) return null;

  const alignClass = ALIGN_CLASSES[hero_align] ?? ALIGN_CLASSES.center;

  return (
    <section
      className={cn("relative overflow-hidden", hasHero ? "pb-24" : "pb-8", !hero_image_url && "bg-hero-dark")}
      style={{ paddingTop: "calc(var(--header-height, 88px) + 48px)" }}
    >
      {hero_image_url && (
        <>
          <div
            className="absolute inset-0 bg-cover bg-no-repeat"
            style={{
              backgroundImage: `url("${hero_image_url}")`,
              backgroundPosition: hero_image_position || "50% 50%",
              transform: `scale(${(hero_image_zoom ?? 100) / 100})`,
              transformOrigin: hero_image_position || "50% 50%",
            }}
          />
          {hero_overlay !== false && <div className="absolute inset-0 bg-black/60" />}
          {hero_image_credit && (
            <a
              href={hero_image_credit.sourceUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="absolute bottom-2 right-3 text-[10px] tracking-wide text-white/50 hover:text-white/80 transition-colors"
            >
              Photo: {hero_image_credit.author} / Wikimedia Commons
            </a>
          )}
        </>
      )}

      <div className="container-lg relative">
        {breadcrumb && breadcrumb.length > 0 && <Breadcrumbs items={breadcrumb} />}
        {hasHero && (
          <div className={cn("max-w-2xl", alignClass)}>
            {hero_badge?.trim() && <span className="badge-dark mb-5">{hero_badge}</span>}
            <h1 className="text-4xl sm:text-5xl font-display font-black text-white mb-5">
              {hero_headline}
            </h1>
            {hero_subheadline?.trim() && (
              <p className="text-lg text-white">{hero_subheadline}</p>
            )}
            {(hero_cta_label?.trim() || hero_secondary_cta_label?.trim()) && (
              <div className={cn("flex flex-wrap gap-3 mt-7", hero_align === "center" && "justify-center")}>
                {hero_cta_label?.trim() && hero_cta_href?.trim() && (
                  <Link href={hero_cta_href} className="btn-primary">
                    {hero_cta_label}
                  </Link>
                )}
                {hero_secondary_cta_label?.trim() && hero_secondary_cta_href?.trim() && (
                  <Link href={hero_secondary_cta_href} className="btn-outline-white">
                    {hero_secondary_cta_label}
                  </Link>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
