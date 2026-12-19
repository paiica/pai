"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Plus, Trash2, Loader2, Star } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";
import { useConfirm } from "@/components/ConfirmDialog";

const EMPTY = { resource_type: "research" as "research" | "career", title: "", description: "", category: "", file_url: "", external_url: "", is_published: false, is_featured: false };

export default function MemberResourcesAdminPage() {
  const { accessToken } = useAuthStore();
  const confirm = useConfirm();
  const [type, setType] = useState<"research" | "career">("research");
  const { data, isLoading, mutate } = useSWR(
    accessToken ? [`/admin/member-resources?type=${type}`, accessToken] : null,
    ([url, token]) => api.get<any>(url, token).then((r) => r.data ?? r),
  );
  const resources: any[] = (data ?? []).filter((r: any) => r.resource_type === type);

  const [createOpen, setCreateOpen] = useState(false);
  const [draft, setDraft] = useState(EMPTY);
  const [saving, setSaving] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!draft.title.trim()) return;
    setSaving(true);
    try {
      await api.post("/admin/member-resources", { ...draft, resource_type: type }, accessToken!);
      setDraft(EMPTY);
      setCreateOpen(false);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to create");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublished(r: any) {
    try {
      await api.patch(`/admin/member-resources/${r.id}`, { is_published: !r.is_published }, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  async function del(id: string, title: string) {
    if (!(await confirm({ description: `Delete "${title}"?`, danger: true }))) return;
    try {
      await api.delete(`/admin/member-resources/${id}`, accessToken!);
      mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to delete");
    }
  }

  return (
    <div className="p-6 lg:p-8 space-y-6 max-w-3xl">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-display font-black text-navy-900">Member Resources</h1>
          <p className="text-slate-500 text-sm mt-0.5">AI Research & Career Development content for members</p>
        </div>
        <button onClick={() => setCreateOpen((v) => !v)} className="btn-primary !py-2 !px-4 !text-xs"><Plus size={13} /> New Resource</button>
      </div>

      <div className="flex gap-2">
        <button onClick={() => setType("research")} className={cn("btn-outline !py-1.5 !px-3 !text-xs", type === "research" && "!bg-navy-900 !text-white")}>AI Research & Resources</button>
        <button onClick={() => setType("career")} className={cn("btn-outline !py-1.5 !px-3 !text-xs", type === "career" && "!bg-navy-900 !text-white")}>Career Development</button>
      </div>

      {createOpen && (
        <form onSubmit={create} className="card p-5 space-y-3">
          <input className="input-base" placeholder="Title *" value={draft.title} onChange={(e) => setDraft((p) => ({ ...p, title: e.target.value }))} required />
          <input className="input-base" placeholder="Description" value={draft.description} onChange={(e) => setDraft((p) => ({ ...p, description: e.target.value }))} />
          <input className="input-base" placeholder="Category" value={draft.category} onChange={(e) => setDraft((p) => ({ ...p, category: e.target.value }))} />
          <input className="input-base" placeholder="File URL (PDF/document)" value={draft.file_url} onChange={(e) => setDraft((p) => ({ ...p, file_url: e.target.value }))} />
          <input className="input-base" placeholder="External link (alternative to file)" value={draft.external_url} onChange={(e) => setDraft((p) => ({ ...p, external_url: e.target.value }))} />
          <div className="flex items-center gap-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.is_published} onChange={(e) => setDraft((p) => ({ ...p, is_published: e.target.checked }))} /> Publish immediately</label>
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={draft.is_featured} onChange={(e) => setDraft((p) => ({ ...p, is_featured: e.target.checked }))} /> Featured</label>
          </div>
          <button type="submit" disabled={saving} className="btn-primary !py-1.5 !px-3 !text-xs">{saving ? <Loader2 size={12} className="animate-spin" /> : null} Create</button>
        </form>
      )}

      {isLoading ? (
        <div className="card p-12 text-center text-slate-400">Loading…</div>
      ) : resources.length === 0 ? (
        <div className="card p-12 text-center text-slate-400">No resources yet.</div>
      ) : (
        <div className="card overflow-hidden p-0">
          {resources.map((r: any) => (
            <div key={r.id} className="flex items-center gap-3 px-5 py-3 border-b border-slate-50 last:border-0">
              {r.is_featured && <Star size={13} className="text-amber-400 fill-amber-400 flex-shrink-0" />}
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-slate-800">{r.title}</p>
                {r.category && <p className="text-xs text-slate-400">{r.category}</p>}
              </div>
              <button onClick={() => togglePublished(r)} className={cn("badge", r.is_published ? "bg-emerald-50 text-emerald-700 border-emerald-200" : "bg-slate-100 text-slate-500")}>
                {r.is_published ? "Published" : "Draft"}
              </button>
              <button onClick={() => del(r.id, r.title)} className="text-red-400 hover:text-red-600"><Trash2 size={13} /></button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
