"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import EnrollButton from "@/components/EnrollButton";

export default function CourseStickyEnrollBar({
  courseId, courseSlug, title, price, level, currencySymbol = "$",
}: {
  courseId: string; courseSlug: string; title: string; price: number; level?: string; currencySymbol?: string;
}) {
  const t = useTranslations("CourseDetail");
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    function onScroll() {
      setVisible(window.scrollY > 520);
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  return (
    <div
      className={`fixed left-0 right-0 z-40 bg-ink-900/95 backdrop-blur border-b border-white/10 transition-transform duration-300 ${visible ? "translate-y-0" : "-translate-y-full"}`}
      style={{ top: "var(--header-height, 148px)" }}
    >
      <div className="container-lg py-3 flex items-center justify-between gap-4">
        <div className="min-w-0">
          <span className="font-display font-black text-white text-sm truncate block">{title}</span>
        </div>
        <div className="flex items-center gap-3 flex-shrink-0">
          <span className="text-white font-display font-black text-lg">
            {price === 0 ? t("free") : `${currencySymbol}${price.toLocaleString()}`}
          </span>
          {/* Same action as the main Enroll button, not a separate path */}
          <EnrollButton
            courseId={courseId}
            courseSlug={courseSlug}
            title={title}
            price={price}
            level={level}
            iconSize={14}
            className="btn-primary !py-2 !px-5 !text-sm flex items-center gap-1.5"
          />
        </div>
      </div>
    </div>
  );
}
