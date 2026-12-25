"use client";

import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import { Crown, CheckCircle2, Download, Star, Loader2, XCircle, Ticket, X } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => (r && typeof r === "object" && "data" in r ? r.data : r));
}

const stripePromises = new Map<string, ReturnType<typeof loadStripe>>();
function getStripe(publishableKey: string) {
  if (!stripePromises.has(publishableKey)) stripePromises.set(publishableKey, loadStripe(publishableKey));
  return stripePromises.get(publishableKey)!;
}

function fmtDate(iso: string | null) {
  if (!iso) return "No expiration";
  return new Date(iso).toLocaleDateString("en-CA", { year: "numeric", month: "long", day: "numeric" });
}

function billingStamp(freq: string) {
  switch (freq) {
    case "monthly": return "Monthly";
    case "annual": return "Annual";
    case "lifetime": return "Lifetime";
    case "one_time": return "One-time";
    default: return freq.replace("_", " ");
  }
}

function billingSuffix(freq: string) {
  return freq === "monthly" ? "/mo" : freq === "annual" ? "/yr" : "";
}

type PromoCheck = { status: "checking" | "valid" | "invalid"; discount_amount?: number; message?: string };

export default function MembershipPage() {
  const confirm = useConfirm();
  const { accessToken } = useAuthStore();
  const searchParams = useSearchParams();

  const { data: myMembership, isLoading: loadingMine, mutate: mutateMine } = useSWR(
    accessToken ? ["/memberships/me", accessToken] : null,
    ([url, token]) => fetcher(url, token),
  );
  const { data: plans } = useSWR(["/membership-plans"], () => api.get<any>("/membership-plans").then((r: any) => r.data ?? r));

  const [checkout, setCheckout] = useState<{ clientSecret: string; publishableKey: string } | null>(null);
  const [purchasing, setPurchasing] = useState<string | null>(null);
  const [downloading, setDownloading] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [promoCode, setPromoCode] = useState("");
  const [promoOpen, setPromoOpen] = useState(false);
  const [promoResults, setPromoResults] = useState<Record<string, PromoCheck>>({});

  // Live, per-plan preview — checks the code against every visible plan's
  // own price/id as it's typed, instead of only finding out it's invalid (or
  // which plan it actually discounts) after a full checkout attempt fails.
  useEffect(() => {
    const code = promoCode.trim();
    if (!code || !plans?.length) { setPromoResults({}); return; }
    const handle = setTimeout(async () => {
      setPromoResults(Object.fromEntries(plans.map((p: any) => [p.id, { status: "checking" } as PromoCheck])));
      const settled = await Promise.allSettled(
        plans.map((plan: any) => {
          const subtotal = Number(plan.promotional_price ?? plan.price);
          return api
            .get<any>(`/promo-codes/validate/${encodeURIComponent(code)}?subtotal=${subtotal}&membershipPlanId=${plan.id}`)
            .then((r: any) => ({ planId: plan.id as string, result: (r.data ?? r) }));
        }),
      );
      setPromoResults((prev) => {
        const next = { ...prev };
        for (const s of settled) {
          if (s.status !== "fulfilled") continue;
          const { planId, result } = s.value;
          next[planId] = result.valid
            ? { status: "valid", discount_amount: result.discount_amount, message: result.message }
            : { status: "invalid", message: result.message };
        }
        return next;
      });
    }, 450);
    return () => clearTimeout(handle);
  }, [promoCode, plans]);

  async function becomeMember(planId: string) {
    setPurchasing(planId);
    try {
      const res: any = await api.post("/payments/membership-checkout", { plan_id: planId, promo_code: promoCode.trim() || undefined }, accessToken!);
      const data = res.data ?? res;
      if (data?.client_secret && data?.publishable_key) {
        setCheckout({ clientSecret: data.client_secret, publishableKey: data.publishable_key });
      } else if (data?.checkout_url) {
        window.location.href = data.checkout_url;
      } else {
        throw new Error("Failed to start checkout");
      }
    } catch (e: any) {
      toast.error(e?.message ?? "Failed to start checkout");
    } finally {
      setPurchasing(null);
    }
  }

  // Continuity across the marketing-site -> student-app SSO hop: a plan
  // picked before logging in comes back as ?plan=<id> here, auto-triggering
  // checkout once instead of making the student click "Become a Member"
  // twice.
  const autoTriggered = useRef(false);
  useEffect(() => {
    const planId = searchParams.get("plan");
    if (!planId || autoTriggered.current || loadingMine || myMembership?.is_effectively_active) return;
    autoTriggered.current = true;
    becomeMember(planId);
  }, [searchParams, loadingMine, myMembership]);

  async function downloadCredential() {
    setDownloading(true);
    try {
      const res = await fetch(`${process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1"}/memberships/me/credential`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      if (!res.ok) throw new Error("Failed to generate credential");
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url; a.download = `${myMembership.membership_number}.pdf`; a.click();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      toast.error(e.message ?? "Failed to download credential");
    } finally {
      setDownloading(false);
    }
  }

  async function cancelSubscription() {
    if (!(await confirm({ description: "Stop auto-renewal? Your membership stays active until the current period ends.", danger: true }))) return;
    setCancelling(true);
    try {
      await api.post("/payments/membership-subscription/cancel", {}, accessToken!);
      toast.success("Auto-renewal stopped");
      mutateMine();
    } catch (e: any) {
      toast.error(e.message ?? "Failed to cancel");
    } finally {
      setCancelling(false);
    }
  }

  if (checkout) {
    return (
      <div className="min-h-screen bg-sand-50 px-6 py-10">
        <div className="max-w-xl mx-auto">
          <div className="flex items-center gap-2 text-navy-900 font-display font-bold mb-4">
            <Crown size={16} /> Complete Your Membership Purchase
          </div>
          <EmbeddedCheckoutProvider stripe={getStripe(checkout.publishableKey)} options={{ clientSecret: checkout.clientSecret }}>
            <EmbeddedCheckout />
          </EmbeddedCheckoutProvider>
        </div>
      </div>
    );
  }

  if (loadingMine) return <div className="min-h-screen bg-sand-50 flex items-center justify-center"><Loader2 size={24} className="animate-spin text-slate-300" /></div>;

  const hasActiveMembership = myMembership && myMembership.is_effectively_active;

  return (
    <div className="min-h-screen bg-sand-50 px-6 py-10">
      <div className="max-w-4xl mx-auto">
        {hasActiveMembership ? (
          <>
            <h1 className="font-display font-black text-navy-900 text-2xl mb-1 flex items-center gap-2"><Crown size={22} className="text-amber-400" /> My PAII Membership</h1>
            <p className="text-slate-500 text-sm mb-8">Manage your membership, benefits, and credential</p>

            <div className="card p-6 mb-6">
              <div className="flex items-center justify-between mb-4">
                <p className="font-display font-bold text-navy-900 text-lg">{myMembership.plan.name}</p>
                <span className="badge bg-emerald-50 text-emerald-700 border-emerald-200">Active</span>
              </div>
              <div className="grid grid-cols-2 gap-4 text-sm mb-5">
                <div><p className="text-[10px] font-bold text-slate-400 uppercase">Membership ID</p><p className="text-slate-700">{myMembership.membership_number}</p></div>
                <div><p className="text-[10px] font-bold text-slate-400 uppercase">Renews / Expires</p><p className="text-slate-700">{myMembership.cancel_at_period_end ? "Will not renew — " : ""}{fmtDate(myMembership.expires_at)}</p></div>
              </div>
              <div className="flex gap-2">
                <button onClick={downloadCredential} disabled={downloading} className="btn-primary !py-2 !px-4 !text-sm">
                  {downloading ? <Loader2 size={13} className="animate-spin" /> : <Download size={13} />} Download Credential
                </button>
                {myMembership.stripe_subscription_id && !myMembership.cancel_at_period_end && (
                  <button onClick={cancelSubscription} disabled={cancelling} className="btn-outline !py-2 !px-4 !text-sm">Stop Auto-Renewal</button>
                )}
              </div>
            </div>

            <div className="card p-6">
              <p className="font-display font-bold text-navy-900 mb-3">Your Benefits</p>
              {myMembership.plan.benefits?.length === 0 ? (
                <p className="text-sm text-slate-400">No benefits configured for this plan.</p>
              ) : (
                <div className="space-y-2">
                  {myMembership.plan.benefits.map((pb: any) => (
                    <div key={pb.id} className="flex items-start gap-2 text-sm text-slate-700">
                      <CheckCircle2 size={14} className="text-teal-500 flex-shrink-0 mt-0.5" />
                      <div><span className="font-semibold">{pb.benefit.title}</span>{pb.limitation_text && <span className="text-slate-400"> — {pb.limitation_text}</span>}</div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </>
        ) : (
          <>
            <div className="mb-10 max-w-2xl">
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-[0.18em] text-teal-700 bg-teal-50 border border-teal-100 rounded-full px-3 py-1 mb-4">
                <Crown size={12} className="text-amber-400" /> PAII Membership
              </div>
              <h1 className="font-display font-black text-ink-900 text-4xl sm:text-5xl leading-[1.05] mb-3">
                Take your AI career <span className="italic text-teal-700">further</span>.
              </h1>
              <p className="text-ink-500 text-[15px] leading-relaxed">
                Member-only resources, course and certification discounts, and a direct line to the AI professional community.
              </p>
            </div>

            {plans && plans.length > 0 && (
              <div className="mb-8">
                {!promoOpen ? (
                  <button
                    onClick={() => setPromoOpen(true)}
                    className="inline-flex items-center gap-1.5 text-sm font-semibold text-ink-500 hover:text-teal-700 transition-colors"
                  >
                    <Ticket size={14} /> Have a promo code?
                  </button>
                ) : (
                  <div className="inline-flex items-stretch rounded-full border-2 border-ink-200 bg-white overflow-hidden focus-within:border-teal-400 focus-within:ring-4 focus-within:ring-teal-50 transition-all">
                    <Ticket size={14} className="self-center ml-4 text-ink-400 shrink-0" />
                    <input
                      autoFocus
                      value={promoCode}
                      onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                      placeholder="PROMO CODE"
                      className="min-w-0 w-44 px-3 py-2.5 text-sm font-mono tracking-wide uppercase placeholder:font-sans placeholder:tracking-normal placeholder:normal-case placeholder:text-ink-300 focus:outline-none"
                    />
                    <button
                      onClick={() => { setPromoOpen(false); setPromoCode(""); setPromoResults({}); }}
                      aria-label="Clear promo code"
                      className="px-4 text-ink-300 hover:text-ink-500 transition-colors"
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
              </div>
            )}

            {!plans || plans.length === 0 ? (
              <div className="card p-12 text-center text-slate-400">No membership plans are available right now — check back soon.</div>
            ) : (
              <div className={cn("grid gap-6", plans.length > 1 ? "sm:grid-cols-2 lg:grid-cols-3" : "max-w-sm")}>
                {plans.map((plan: any) => {
                  const basePrice = Number(plan.promotional_price ?? plan.price);
                  const promo = promoResults[plan.id];
                  const discountedPrice = promo?.status === "valid" ? Math.max(0, basePrice - (promo.discount_amount ?? 0)) : null;
                  return (
                    <div
                      key={plan.id}
                      className={cn(
                        "rounded-2xl",
                        plan.is_recommended ? "p-[1.5px] bg-gradient-to-br from-teal-400 via-teal-500 to-navy-700" : "p-[1.5px] bg-ink-100",
                      )}
                    >
                      <div className="rounded-[15px] bg-white overflow-hidden h-full flex flex-col">
                        <div className="p-6 pb-5">
                          <div className="flex items-start justify-between gap-2">
                            <p className="font-display font-bold text-ink-900 text-xl">{plan.name}</p>
                            <span className="shrink-0 text-[10px] font-bold uppercase tracking-widest text-teal-700 bg-teal-50 border border-teal-100 rounded-full px-2.5 py-1 flex items-center gap-1">
                              {plan.is_recommended && <Star size={9} className="fill-teal-700" />}
                              {billingStamp(plan.billing_frequency)}
                            </span>
                          </div>
                          {plan.description && <p className="text-sm text-ink-500 mt-2">{plan.description}</p>}

                          <div className="mt-6">
                            {discountedPrice !== null ? (
                              <>
                                <p className="font-mono tabular-nums text-sm text-ink-400 line-through">${basePrice.toFixed(2)}</p>
                                <p className="font-mono tabular-nums text-4xl font-black text-teal-700 leading-none mt-0.5">
                                  ${discountedPrice.toFixed(2)}
                                  <span className="text-xs font-sans font-normal text-ink-400 ml-1 tracking-normal align-top">{billingSuffix(plan.billing_frequency)}</span>
                                </p>
                                <p className="text-xs font-semibold text-teal-600 mt-1.5">{promo?.message}</p>
                              </>
                            ) : (
                              <>
                                <p className="font-mono tabular-nums text-4xl font-black text-ink-900 leading-none">
                                  ${basePrice.toFixed(2)}
                                  <span className="text-xs font-sans font-normal text-ink-400 ml-1 tracking-normal align-top">{billingSuffix(plan.billing_frequency)}</span>
                                </p>
                                {plan.promotional_price && <p className="font-mono tabular-nums text-xs text-ink-400 line-through mt-1">${Number(plan.price).toFixed(2)}</p>}
                                {promo?.status === "checking" && (
                                  <p className="text-xs text-ink-400 mt-1.5 flex items-center gap-1"><Loader2 size={11} className="animate-spin" /> Checking code…</p>
                                )}
                                {promo?.status === "invalid" && <p className="text-xs text-rose-500 mt-1.5">{promo.message}</p>}
                              </>
                            )}
                          </div>

                          <div className="space-y-1.5 mt-6">
                            {plan.benefits?.map((pb: any) => (
                              <div key={pb.id} className="flex items-start gap-1.5 text-xs text-ink-600">
                                <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {pb.benefit.title}
                              </div>
                            ))}
                            {plan.free_courses?.length > 0 && (
                              <div className="flex items-start gap-1.5 text-xs text-ink-600">
                                <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {plan.free_courses.length} free course(s)
                              </div>
                            )}
                            {plan.discount_rules?.length > 0 && (
                              <div className="flex items-start gap-1.5 text-xs text-ink-600">
                                <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> Course & certification discounts
                              </div>
                            )}
                          </div>
                        </div>

                        {/* Ticket-stub perforation separating the benefits manifest from price/CTA */}
                        <div className="relative mt-auto mx-6">
                          <div className="border-t border-dashed border-ink-200" />
                          <span className="absolute left-0 top-1/2 -translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-sand-50" />
                          <span className="absolute right-0 top-1/2 translate-x-1/2 -translate-y-1/2 w-4 h-4 rounded-full bg-sand-50" />
                        </div>

                        <div className="p-6 pt-5">
                          <button
                            onClick={() => becomeMember(plan.id)}
                            disabled={purchasing === plan.id}
                            className={cn("w-full justify-center !py-2.5", plan.is_recommended ? "btn-gold" : "btn-primary")}
                          >
                            {purchasing === plan.id ? <Loader2 size={14} className="animate-spin" /> : "Become a Member"}
                          </button>
                          {plan.terms_and_conditions && <p className="text-[10px] text-ink-400 mt-2">{plan.terms_and_conditions}</p>}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
