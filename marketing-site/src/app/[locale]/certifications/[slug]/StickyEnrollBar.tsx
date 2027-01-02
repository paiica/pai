"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import CertEmblem from "@/components/CertEmblem";
import CertCTAButton from "@/components/CertCTAButton";

// Slides in under the site header once the hero's button has scrolled away,
// so the price and the (status-aware) button are always one click away.
export default function StickyEnrollBar({
  certId, slug, title, acronym, level, price, memberPrice, currencySymbol = "$",
}: {
  certId: string; slug: string; title: string; acronym: string; level?: string;
  price: number; memberPrice?: number | null; currencySymbol?: string;
}) {
  const t = useTranslations("CertificationDetail");
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > 560);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      className={`fixed left-0 right-0 z-40 bg-ink-900/95 backdrop-blur border-b border-white/10 transition-transform duration-300 ${visible ? "translate-y-0" : "-translate-y-[200%]"}`}
      style={{ top: "var(--header-height, 148px)" }}
      aria-hidden={!visible}
    >
      <div className="container-lg py-2.5 flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <CertEmblem acronym={acronym} level={level} title="" className="w-10 h-10 flex-shrink-0" />
          {/* The emblem already carries the acronym, so on phones the room
              goes to the price and the button. */}
          <span className="hidden font-display font-bold text-white text-sm truncate sm:block">
            {title} <span className="text-white/60">({acronym})</span>
          </span>
        </div>
        <div className="flex items-center gap-4 flex-shrink-0">
          <div className="text-end leading-tight">
            {memberPrice != null ? (
              <>
                <div className="text-white font-display font-bold text-base">
                  {currencySymbol}{memberPrice.toLocaleString()} <span className="hidden text-[11px] font-sans font-semibold text-teal-300 sm:inline">{t("memberPrice")}</span>
                </div>
                <div className="hidden text-white/60 text-xs sm:block">{t("fullPrice")} {currencySymbol}{price.toLocaleString()}</div>
              </>
            ) : price > 0 ? (
              <div className="text-white font-display font-bold text-lg">{currencySymbol}{price.toLocaleString()}</div>
            ) : null}
          </div>
          <CertCTAButton
            certId={certId}
            certSlug={slug}
            title={title}
            price={price}
            className="inline-flex items-center justify-center gap-1.5 bg-white hover:bg-teal-50 text-ink-900 font-bold text-sm px-5 py-2 rounded-full transition-colors whitespace-nowrap"
          />
        </div>
      </div>
    </div>
  );
}
