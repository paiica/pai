"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { sendGAEvent } from "@next/third-parties/google";
import { ShoppingCart, CheckCircle2, Loader2 } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import { useCart } from "@/contexts/cart-context";

// The one "Enroll" action on a course page — the main card button, the
// sticky bar and the bottom call-to-action all render this, so they always
// do the same thing:
//   - signed in: add the course to the account cart, then open the cart;
//   - signed out: open the student portal's guest cart with this course
//     added (/cart?add=course:<slug>), where the visitor can create an
//     account or sign in to check out.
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
  const { user, hydrated, ssoLink } = useAuth();
  const { addItem, hasItem }   = useCart();
  const [submitting, setSubmitting] = useState(false);
  const inCart = hasItem(courseId);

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
