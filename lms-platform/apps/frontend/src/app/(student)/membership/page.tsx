"use client";

import { useState, useEffect, useRef } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";
import toast from "react-hot-toast";
import { loadStripe } from "@stripe/stripe-js";
import { EmbeddedCheckoutProvider, EmbeddedCheckout } from "@stripe/react-stripe-js";
import { Crown, CheckCircle2, Download, Star, Loader2, XCircle, Tag } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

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

export default function MembershipPage() {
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
    if (!confirm("Stop auto-renewal? Your membership stays active until the current period ends.")) return;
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
      <div className="min-h-screen bg-[#f7f8fa] px-6 py-10">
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

  if (loadingMine) return <div className="min-h-screen bg-[#f7f8fa] flex items-center justify-center"><Loader2 size={24} className="animate-spin text-slate-300" /></div>;

  const hasActiveMembership = myMembership && myMembership.is_effectively_active;

  return (
    <div className="min-h-screen bg-[#f7f8fa] px-6 py-10">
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
            <h1 className="font-display font-black text-navy-900 text-2xl mb-1">Take Your AI Journey Further</h1>
            <p className="text-slate-500 text-sm mb-8 max-w-2xl">Become a PAII Member and unlock exclusive learning opportunities, professional benefits, special discounts, and access to a growing community of artificial intelligence professionals.</p>

            {plans && plans.length > 0 && (
              <div className="flex items-center gap-2 mb-6 max-w-xs">
                <Tag size={13} className="text-slate-400 flex-shrink-0" />
                <input
                  value={promoCode}
                  onChange={(e) => setPromoCode(e.target.value.toUpperCase())}
                  placeholder="Promo code (optional)"
                  className="input-base !py-2 !text-sm"
                />
              </div>
            )}

            {!plans || plans.length === 0 ? (
              <div className="card p-12 text-center text-slate-400">No membership plans are available right now — check back soon.</div>
            ) : (
              <div className={cn("grid gap-5", plans.length > 1 ? "sm:grid-cols-2 lg:grid-cols-3" : "max-w-sm")}>
                {plans.map((plan: any) => (
                  <div key={plan.id} className={cn("card p-6 relative", plan.is_recommended && "ring-2 ring-teal-400")}>
                    {plan.is_recommended && (
                      <span className="absolute -top-2.5 left-5 bg-teal-500 text-white text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full flex items-center gap-1">
                        <Star size={10} className="fill-white" /> Recommended
                      </span>
                    )}
                    <p className="font-display font-bold text-navy-900 text-lg">{plan.name}</p>
                    {plan.description && <p className="text-xs text-slate-500 mt-1">{plan.description}</p>}
                    <p className="text-3xl font-black text-navy-900 mt-4">
                      ${Number(plan.promotional_price ?? plan.price).toFixed(2)}
                      <span className="text-xs font-normal text-slate-400"> / {plan.billing_frequency.replace("_", " ")}</span>
                    </p>
                    {plan.promotional_price && <p className="text-xs text-slate-400 line-through">${Number(plan.price).toFixed(2)}</p>}

                    <div className="space-y-1.5 my-5">
                      {plan.benefits?.map((pb: any) => (
                        <div key={pb.id} className="flex items-start gap-1.5 text-xs text-slate-600">
                          <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {pb.benefit.title}
                        </div>
                      ))}
                      {plan.free_courses?.length > 0 && (
                        <div className="flex items-start gap-1.5 text-xs text-slate-600">
                          <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {plan.free_courses.length} free course(s)
                        </div>
                      )}
                      {plan.discount_rules?.length > 0 && (
                        <div className="flex items-start gap-1.5 text-xs text-slate-600">
                          <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> Course & certification discounts
                        </div>
                      )}
                    </div>

                    <button onClick={() => becomeMember(plan.id)} disabled={purchasing === plan.id} className="btn-primary w-full justify-center !py-2.5">
                      {purchasing === plan.id ? <Loader2 size={14} className="animate-spin" /> : "Become a Member"}
                    </button>
                    {plan.terms_and_conditions && <p className="text-[10px] text-slate-400 mt-2">{plan.terms_and_conditions}</p>}
                  </div>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
