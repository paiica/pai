"use client";

import useSWR from "swr";
import { BookOpen, Download, ExternalLink, Star } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";

function fetcher(url: string, token: string) {
  return api.get<any>(url, token).then((r: any) => r.data ?? r);
}

export default function AiResearchResourcesPage() {
  const { accessToken } = useAuthStore();
  const { data, isLoading } = useSWR(
    accessToken ? ["/member-resources?type=research", accessToken] : null,
    ([url, token]) => fetcher(url, token),
  );
  const resources: any[] = data ?? [];

  return (
    <div className="min-h-screen bg-[#f7f8fa] px-6 py-10">
      <div className="max-w-3xl mx-auto">
        <h1 className="font-display font-black text-navy-900 text-2xl mb-1">AI Research and Resources</h1>
        <p className="text-slate-500 text-sm mb-8">Access selected research materials, industry reports, guides, publications, and educational resources to help you stay informed about the latest developments in artificial intelligence.</p>

        {isLoading ? (
          <div className="space-y-3">{[1, 2, 3].map((i) => <div key={i} className="h-20 rounded-2xl animate-pulse bg-slate-200" />)}</div>
        ) : resources.length === 0 ? (
          <div className="card p-12 text-center">
            <BookOpen size={36} className="mx-auto mb-3 text-slate-300" />
            <p className="font-semibold text-navy-800">No resources published yet</p>
            <p className="text-sm text-slate-400 mt-1">Check back soon — new research and guides are added regularly.</p>
          </div>
        ) : (
          <div className="space-y-3">
            {resources.map((r: any) => (
              <div key={r.id} className="card p-5 flex items-start gap-4">
                <div className="w-10 h-10 rounded-xl bg-navy-50 text-navy-700 flex items-center justify-center flex-shrink-0">
                  <BookOpen size={18} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-navy-900 flex items-center gap-1.5">
                    {r.is_featured && <Star size={12} className="text-amber-400 fill-amber-400" />} {r.title}
                  </p>
                  {r.category && <p className="text-xs text-teal-600 mt-0.5">{r.category}</p>}
                  {r.description && <p className="text-sm text-slate-500 mt-1">{r.description}</p>}
                </div>
                {(r.file_url || r.external_url) && (
                  <a href={r.file_url || r.external_url} target="_blank" rel="noreferrer" className="btn-outline !py-1.5 !px-3 !text-xs flex-shrink-0">
                    {r.file_url ? <><Download size={12} /> Download</> : <><ExternalLink size={12} /> View</>}
                  </a>
                )}
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
