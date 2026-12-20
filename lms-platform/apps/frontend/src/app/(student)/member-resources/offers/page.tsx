"use client";

import useSWR from "swr";
import { Gift, ExternalLink, Tag } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data ?? r);
}

export default function ExclusiveOffersPage() {
  const { accessToken } = useAuthStore();
  const { data, isLoading } = useSWR(
    accessToken ? ["/member-offers", accessToken] : null,
    ([url, token]) => fetcher(url, token),
  );
  const offers: any[] = data ?? [];

  return (
    <div className="min-h-screen bg-[#f7f8fa] px-6 py-10">
      <div className="max-w-3xl mx-auto">
        <h1 className="font-display font-black text-navy-900 text-2xl mb-1">Exclusive Member Offers</h1>
        <p className="text-slate-500 text-sm mb-8">Discover special offers from PAII and participating technology, education, and industry partners.</p>

        {isLoading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-24 rounded-2xl animate-pulse bg-slate-200" />)}</div>
        ) : offers.length === 0 ? (
          <div className="card p-12 text-center">
            <Gift size={36} className="mx-auto mb-3 text-slate-300" />
            <p className="font-semibold text-navy-800">No offers available right now</p>
            <p className="text-sm text-slate-400 mt-1">Check back soon — new partner offers are added regularly.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {offers.map((o: any) => (
              <div key={o.id} className="card p-5">
                <div className="flex items-start justify-between gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-xs font-semibold text-teal-600 uppercase tracking-wide">{o.partner_name}</p>
                    <p className="text-sm font-bold text-navy-900 mt-0.5">{o.title}</p>
                    {o.description && <p className="text-sm text-slate-500 mt-1">{o.description}</p>}
                    {o.promo_code && (
                      <p className="text-xs text-slate-600 mt-2 flex items-center gap-1.5"><Tag size={12} /> Code: <span className="font-mono font-bold">{o.promo_code}</span></p>
                    )}
                  </div>
                  <a href={o.destination_url} target="_blank" rel="noreferrer" className="btn-primary !py-1.5 !px-3 !text-xs flex-shrink-0">
                    View Offer <ExternalLink size={12} />
                  </a>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
