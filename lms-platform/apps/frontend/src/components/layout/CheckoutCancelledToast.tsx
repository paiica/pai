"use client";

import { Suspense, useEffect } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import toast from "react-hot-toast";

// Every Stripe checkout flow's cancel_url lands back on one of this app's
// catalog/billing pages with ?checkout=cancelled appended (see
// payments.service.ts) — previously that meant a student whose card was
// declined, or who just backed out of Stripe, was dropped on a page with
// zero indication anything had happened. Mounted once in the (student)
// layout so every one of those landing pages gets this for free.
function CheckoutCancelledToastInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const t = useTranslations("Checkout");

  useEffect(() => {
    if (searchParams.get("checkout") !== "cancelled") return;
    toast.error(t("checkoutCancelled"), { duration: 6000 });
    const rest = new URLSearchParams(searchParams);
    rest.delete("checkout");
    const query = rest.toString();
    router.replace(query ? `${pathname}?${query}` : pathname);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  return null;
}

export default function CheckoutCancelledToast() {
  return (
    <Suspense fallback={null}>
      <CheckoutCancelledToastInner />
    </Suspense>
  );
}
