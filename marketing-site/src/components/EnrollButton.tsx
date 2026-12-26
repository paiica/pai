"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import { sendGAEvent } from "@next/third-parties/google";
import { ShoppingCart, CheckCircle2, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useCart } from "@/contexts/cart-context";

const API = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

// The one "Enroll" action on a course page — the main card button, the
// sticky bar and the bottom call-to-action all render this, so they always
// do the same thing:
//   - signed in: add the course to the account cart, then open the cart;
//   - signed out: open the student portal's guest cart with this course
//     added (/cart?add=course:<slug>), where the visitor can create an
//     account or sign in to check out.
// A signed-in student who already has the course — enrolled directly, or as
// a free required course of a certification they're enrolled in — gets a
// link into the student portal instead ("Go to Course" / "Included with
// CAIP"); the backend refuses to sell those courses again anyway.
export default function EnrollButton({
  courseId,
  courseSlug,
  title,
  price,
  level,
  className,
  iconSize = 18,
}: {
  courseId: string;
  courseSlug: string;
  title: string;
  price: number;
  level?: string;
  className?: string;
  iconSize?: number;
}) {
  const t = useTranslations("CourseDetail");
  const { user, hydrated, ssoLink, accessToken } = useAuth();
  const { addItem, hasItem }   = useCart();
  const [submitting, setSubmitting] = useState(false);
  const [owned, setOwned] = useState<{ href: string; includedWith: string | null } | null>(null);
  const inCart = hasItem(courseId);

  useEffect(() => {
    if (!user || !accessToken) { setOwned(null); return; }
    let cancelled = false;
    fetch(`${API}/prep-courses/my/all-courses`, { headers: { Authorization: `Bearer ${accessToken}` } })
      .then((r) => (r.ok ? r.json() : null))
      .then((json) => {
        if (cancelled || !json) return;
        const rows: any[] = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
        const direct = rows.find((r) => r.course_id === courseId && r.source !== "certification");
        const bundled = rows.find((r) => r.course_id === courseId && r.source === "certification");
        if (direct) {
          setOwned({ href: `/learn/course/${direct.id}`, includedWith: direct.included_with_acronym ?? null });
        } else if (bundled) {
          setOwned({
            href: bundled.resume_lesson_id
              ? `/learn/${bundled.cert_enrollment_id}/lesson/${bundled.resume_lesson_id}`
              : `/learn/${bundled.cert_enrollment_id}`,
            includedWith: bundled.cert_acronym ?? null,
          });
        }
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, [user, accessToken, courseId]);

  async function handleEnroll() {
    setSubmitting(true);
    try {
      if (!user) {
        sendGAEvent("event", "add_to_cart", { currency: "USD", value: price, items: [{ item_id: courseId, item_name: title, price }] });
        // ssoLink with no session is a plain link to the portal (it still
        // carries any referral code along).
        window.location.href = await ssoLink(`/cart?add=${encodeURIComponent(`course:${courseSlug}`)}`);
        return;
      }
      // Must await this — redirecting to the student portal (a different
      // origin, so this is a full page unload) before the POST resolves
      // aborts the in-flight request, leaving this button showing "In Cart"
      // for an item that was never actually saved server-side.
      if (!inCart) {
        await addItem({ id: courseId, type: "course", slug: courseSlug, title, price, level });
        sendGAEvent("event", "add_to_cart", { currency: "USD", value: price, items: [{ item_id: courseId, item_name: title, price }] });
      }
      window.location.href = await ssoLink("/cart");
    } catch {
      setSubmitting(false);
    }
  }

  const base = className ?? "w-full btn-primary !py-4 !text-base justify-center flex items-center gap-2 mb-3";
  const label = price === 0 ? t("enrollFree") : t("enroll");

  if (!hydrated) {
    return <div className={`${base} opacity-50 pointer-events-none`}><ShoppingCart size={iconSize} />{label}</div>;
  }

  if (owned) {
    return (
      <button onClick={async () => { window.location.href = await ssoLink(owned.href); }} className={base}>
        <CheckCircle2 size={iconSize} />
        {owned.includedWith ? t("includedWith", { acronym: owned.includedWith }) : t("goToCourse")}
      </button>
    );
  }

  if (inCart) {
    return (
      <button onClick={async () => { window.location.href = await ssoLink("/cart"); }} className={base}>
        <CheckCircle2 size={iconSize} /> {t("inCartViewCart")}
      </button>
    );
  }

  return (
    <button onClick={handleEnroll} disabled={submitting} className={`${base} disabled:opacity-60`}>
      {submitting ? <Loader2 size={iconSize} className="animate-spin" /> : <ShoppingCart size={iconSize} />}
      {submitting ? t("redirecting") : label}
    </button>
  );
}
