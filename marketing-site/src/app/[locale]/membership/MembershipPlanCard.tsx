"use client";

import { useState } from "react";
import { Star, CheckCircle2, Loader2, Crown } from "lucide-react";
import { useAuth } from "@/contexts/auth-context";
import LoginModal from "@/components/LoginModal";

export default function MembershipPlanCard({ plan }: { plan: any }) {
  const { user, hydrated, ssoLink } = useAuth();
  const [showLogin, setShowLogin] = useState(false);
  const [redirecting, setRedirecting] = useState(false);

  async function becomeMember() {
    setRedirecting(true);
    try {
      window.location.href = await ssoLink(`/membership?plan=${plan.id}`);
    } catch {
      setRedirecting(false);
    }
  }

  function handleClick() {
    if (!user) { setShowLogin(true); return; }
    becomeMember();
  }

  return (
    <div className={`card-base p-6 relative flex flex-col ${plan.is_recommended ? "ring-2 ring-teal-400" : ""}`}>
      {plan.is_recommended && (
        <span className="absolute -top-2.5 left-6 bg-teal-700 text-white text-[10px] font-bold uppercase tracking-wide px-2 py-0.5 rounded-full flex items-center gap-1">
          <Star size={10} className="fill-white" /> Recommended
        </span>
      )}
      <p className="font-display font-bold text-ink-900 text-lg flex items-center gap-1.5"><Crown size={16} className="text-amber-400" /> {plan.name}</p>
      {plan.description && <p className="text-xs text-slate-500 mt-1">{plan.description}</p>}
      <p className="text-3xl font-black text-ink-900 mt-4">
        ${Number(plan.promotional_price ?? plan.price).toFixed(2)}
        <span className="text-xs font-normal text-slate-400"> / {plan.billing_frequency.replace("_", " ")}</span>
      </p>
      {plan.promotional_price && <p className="text-xs text-slate-400 line-through">${Number(plan.price).toFixed(2)}</p>}

      <div className="space-y-1.5 my-5 flex-1">
        {plan.benefits?.map((pb: any) => (
          <div key={pb.id} className="flex items-start gap-1.5 text-xs text-slate-600">
            <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {pb.benefit.title}
          </div>
        ))}
        {plan.free_courses?.length > 0 && (
          <div className="flex items-start gap-1.5 text-xs text-slate-600">
            <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> {plan.free_courses.length} free course(s) included
          </div>
        )}
        {plan.discount_rules?.length > 0 && (
          <div className="flex items-start gap-1.5 text-xs text-slate-600">
            <CheckCircle2 size={12} className="text-teal-500 flex-shrink-0 mt-0.5" /> Course & certification discounts
          </div>
        )}
      </div>

      <button onClick={handleClick} disabled={!hydrated || redirecting} className="btn-primary w-full justify-center !py-2.5 disabled:opacity-60">
        {redirecting ? <Loader2 size={14} className="animate-spin" /> : "Become a Member"}
      </button>
      {plan.terms_and_conditions && <p className="text-[10px] text-slate-400 mt-2">{plan.terms_and_conditions}</p>}

      {showLogin && <LoginModal onClose={() => setShowLogin(false)} />}
    </div>
  );
}
