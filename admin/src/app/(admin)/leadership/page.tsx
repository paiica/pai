"use client";

import { useState, useRef, useId } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ShieldCheck, Loader2, Upload, Plus, Pencil, Trash2, ChevronUp, ChevronDown, Eye, EyeOff, Star } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";

type Member = {
  id: string;
  section: "founder" | "advisory_board" | "executive";
  is_lead: boolean;
  name: string;
  hide_name_publicly: boolean;
  title: string;
  description: string;
  responsibilities: string[];
  bio: string;
  expertise_areas: string[];
  image_url: string;
  linkedin_url: string;
  website_url: string;
  email: string;
  sort_order: number;
  is_visible: boolean;
};

type FormState = {
  id: string | null;
  section: Member["section"];
  is_lead: boolean;
  name: string;
  hide_name_publicly: boolean;
  title: string;
  description: string;
  responsibilities: string;
  bio: string;
  expertise_areas: string;
  image_url: string;
  linkedin_url: string;
  website_url: string;
  email: string;
  is_visible: boolean;
};

const SECTIONS: { key: Member["section"]; label: string; leadLabel: string; hint: string }[] = [
  { key: "founder", label: "Founder & President", leadLabel: "Founder", hint: "The Institute's highest institutional leadership position. Usually a single entry." },
  { key: "advisory_board", label: "International Advisory Board", leadLabel: "Chairman", hint: "Strategic advisors. Mark one as Chairman to give them the distinguished card." },
  { key: "executive", label: "Executive Leadership Team", leadLabel: "Managing Director", hint: "Day-to-day executive management. Mark one as Managing Director to give them the distinguished card." },
];

function emptyForm(section: Member["section"]): FormState {
  return {
    id: null, section, is_lead: false, name: "", hide_name_publicly: false, title: "", description: "",
    responsibilities: "", bio: "", expertise_areas: "", image_url: "", linkedin_url: "", website_url: "", email: "",
    is_visible: true,
  };
}

function fetcher(url: string, token: string) {
  return api.get<{ data: Member[] }>(url, token).then((r) => r.data);
}

async function uploadImage(file: File, token: string, refreshTokens: () => Promise<boolean>): Promise<string> {
  const formData = new FormData();
  formData.append("file", file);
  let activeToken = token;
  let res = await fetch(`${API_BASE}/uploads/content-image?purpose=branding`, {
    method: "POST",
    headers: { Authorization: `Bearer ${activeToken}` },
    body: formData,
  });
  if (res.status === 401) {
    const refreshed = await refreshTokens();
    if (!refreshed) throw new Error("Session expired — please sign in again");
    activeToken = useAuthStore.getState().accessToken!;
    res = await fetch(`${API_BASE}/uploads/content-image?purpose=branding`, {
      method: "POST",
      headers: { Authorization: `Bearer ${activeToken}` },
      body: formData,
    });
  }
  const json = await res.json().catch(() => null);
  if (!res.ok) throw new Error(json?.message ?? "Upload failed");
  const url = json?.data?.url ?? json?.url;
  if (!url) throw new Error("Upload succeeded but no URL was returned");
  return url;
}

export default function LeadershipPage() {
  const fieldId = useId();
  const confirm = useConfirm();
  const { accessToken, refreshTokens } = useAuthStore();
  const { data: members, mutate } = useSWR(
    accessToken ? ["/leadership", accessToken] : null,
    ([url, t]: [string, string]) => fetcher(url, t)
  );

  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  async function callWithRefresh<T>(fn: (token: string) => Promise<T>): Promise<T> {
    let token = accessToken!;
    try {
      return await fn(token);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) {
        const ok = await refreshTokens();
        if (!ok) throw new Error("Session expired — please sign in again");
        token = useAuthStore.getState().accessToken!;
        return await fn(token);
      }
      throw err;
    }
  }

  function openAdd(section: Member["section"]) {
    setForm(emptyForm(section));
  }

  function openEdit(member: Member) {
    setForm({
      id: member.id,
      section: member.section,
      is_lead: member.is_lead,
      name: member.name,
      hide_name_publicly: member.hide_name_publicly,
      title: member.title,
      description: member.description,
      responsibilities: member.responsibilities.join("\n"),
      bio: member.bio,
      expertise_areas: member.expertise_areas.join("\n"),
      image_url: member.image_url,
      linkedin_url: member.linkedin_url,
      website_url: member.website_url,
      email: member.email,
      is_visible: member.is_visible,
    });
  }

  async function handleUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !accessToken || !form) return;
    setUploading(true);
    try {
      const url = await uploadImage(file, accessToken, refreshTokens);
      setForm({ ...form, image_url: url });
      toast.success("Photo uploaded");
    } catch (err: any) {
      toast.error(err.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    if (!form) return;
    setSaving(true);
    const body = {
      section: form.section,
      is_lead: form.is_lead,
      name: form.name.trim(),
      hide_name_publicly: form.hide_name_publicly,
      title: form.title.trim(),
      description: form.description.trim(),
      responsibilities: form.responsibilities.split("\n").map((s) => s.trim()).filter(Boolean),
      bio: form.bio.trim(),
      expertise_areas: form.expertise_areas.split("\n").map((s) => s.trim()).filter(Boolean),
      image_url: form.image_url.trim(),
      linkedin_url: form.linkedin_url.trim(),
      website_url: form.website_url.trim(),
      email: form.email.trim(),
      is_visible: form.is_visible,
    };
    try {
      if (form.id) {
        await callWithRefresh((token) => api.patch<any>(`/leadership/${form.id}`, body, token));
        toast.success("Member updated");
      } else {
        const sectionCount = (members ?? []).filter((m) => m.section === form.section).length;
        await callWithRefresh((token) => api.post<any>("/leadership", { ...body, sort_order: sectionCount }, token));
        toast.success("Member added");
      }
      setForm(null);
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to save");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(member: Member) {
    if (!(await confirm({ description: `Remove ${member.name} from the leadership roster?`, danger: true }))) return;
    try {
      await callWithRefresh((token) => api.delete<any>(`/leadership/${member.id}`, token));
      toast.success("Member removed");
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to remove");
    }
  }

  async function handleToggleVisible(member: Member) {
    try {
      await callWithRefresh((token) => api.patch<any>(`/leadership/${member.id}`, { is_visible: !member.is_visible }, token));
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  async function handleMove(section: Member["section"], index: number, direction: -1 | 1) {
    const list = (members ?? []).filter((m) => m.section === section);
    const target = index + direction;
    if (target < 0 || target >= list.length) return;
    const a = list[index];
    const b = list[target];
    try {
      await mutate(
        (members ?? []).map((m) => (m.id === a.id ? { ...m, sort_order: b.sort_order } : m.id === b.id ? { ...m, sort_order: a.sort_order } : m)),
        false
      );
      await Promise.all([
        callWithRefresh((token) => api.patch<any>(`/leadership/${a.id}`, { sort_order: b.sort_order }, token)),
        callWithRefresh((token) => api.patch<any>(`/leadership/${b.id}`, { sort_order: a.sort_order }, token)),
      ]);
      await mutate();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to reorder");
      await mutate();
    }
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <ShieldCheck size={20} className="text-navy-600" />
          <h1 className="text-2xl font-display font-black text-navy-900">Leadership &amp; Governance</h1>
        </div>
        <p className="text-slate-500 text-sm">
          Manage the roster shown on the public Leadership &amp; Governance page — add or remove people, update titles,
          photos, and responsibilities without touching code.
        </p>
      </div>

      {SECTIONS.map(({ key, label, leadLabel, hint }, fieldIdx) => {
        const list = (members ?? []).filter((m) => m.section === key);
        return (
          <div key={key} className="card p-6 mb-6">
            <div className="flex items-start justify-between gap-4 mb-1">
              <h2 className="font-semibold text-navy-900">{label}</h2>
              <button type="button" onClick={() => openAdd(key)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-navy-300 hover:text-navy-700 transition-colors flex-shrink-0">
                <Plus size={13} /> Add
              </button>
            </div>
            <p className="text-xs text-slate-400 mb-4">{hint}</p>

            {!members && <p className="text-xs text-slate-400">Loading…</p>}
            {members && list.length === 0 && <p className="text-xs text-slate-400">No one added yet.</p>}

            <div className="space-y-2">
              {list.map((member, index) => (
                <div key={member.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50/60">
                  <div className="flex flex-col -my-1 flex-shrink-0">
                    <button type="button" onClick={() => handleMove(key, index, -1)} disabled={index === 0}
                      aria-label="Move up" className="text-slate-400 hover:text-navy-700 disabled:opacity-25">
                      <ChevronUp size={14} />
                    </button>
                    <button type="button" onClick={() => handleMove(key, index, 1)} disabled={index === list.length - 1}
                      aria-label="Move down" className="text-slate-400 hover:text-navy-700 disabled:opacity-25">
                      <ChevronDown size={14} />
                    </button>
                  </div>

                  {member.image_url ? (
                    <img src={member.image_url} alt={member.name} className="w-11 h-11 rounded-xl object-cover flex-shrink-0" />
                  ) : (
                    <div className="w-11 h-11 rounded-xl bg-navy-700 text-white flex items-center justify-center text-xs font-black flex-shrink-0">
                      {member.name.split(" ").map((p) => p[0]).filter(Boolean).slice(0, 2).join("")}
                    </div>
                  )}

                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-800 truncate">{member.name || <span className="italic text-slate-400">(no name on file)</span>}</span>
                      {member.is_lead && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-gold-600 bg-gold-50 px-1.5 py-0.5 rounded flex-shrink-0">
                          <Star size={10} /> {leadLabel}
                        </span>
                      )}
                      {member.hide_name_publicly && (
                        <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-500 bg-slate-100 px-1.5 py-0.5 rounded flex-shrink-0">
                          <EyeOff size={10} /> Name hidden publicly
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-400 truncate">{member.title}</div>
                  </div>

                  <button type="button" onClick={() => handleToggleVisible(member)} title={member.is_visible ? "Visible — click to hide" : "Hidden — click to show"}
                    className="text-slate-400 hover:text-navy-700 flex-shrink-0">
                    {member.is_visible ? <Eye size={15} /> : <EyeOff size={15} />}
                  </button>
                  <button type="button" onClick={() => openEdit(member)} className="text-slate-400 hover:text-navy-700 flex-shrink-0">
                    <Pencil size={15} />
                  </button>
                  <button type="button" onClick={() => handleDelete(member)} className="text-slate-400 hover:text-red-600 flex-shrink-0">
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            {form && form.section === key && (
              <form onSubmit={handleSave} className="mt-4 pt-4 border-t border-slate-100 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor={`${fieldId}-name-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Name</label>
                    <input id={`${fieldId}-name-${fieldIdx}`} type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })}
                      required className="input-base" placeholder="Full name" />
                  </div>
                  <div>
                    <label htmlFor={`${fieldId}-title-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Title</label>
                    <input id={`${fieldId}-title-${fieldIdx}`} type="text" value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })}
                      required className="input-base" placeholder="Official position" />
                  </div>
                </div>

                <div>
                  <label htmlFor={`${fieldId}-short-description-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Short Description</label>
                  <textarea id={`${fieldId}-short-description-${fieldIdx}`} value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })}
                    className="input-base h-20 resize-none" placeholder="One or two sentences describing their role" />
                </div>

                <div>
                  <label htmlFor={`${fieldId}-key-responsibilities-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Key Responsibilities</label>
                  <textarea id={`${fieldId}-key-responsibilities-${fieldIdx}`} value={form.responsibilities} onChange={(e) => setForm({ ...form, responsibilities: e.target.value })}
                    className="input-base h-24 resize-none" placeholder={"One per line, e.g.\nAI research and innovation\nEmerging AI technologies"} />
                  <p className="text-xs text-slate-400 mt-1.5">One responsibility per line.</p>
                </div>

                <div>
                  <label htmlFor={`${fieldId}-biography-optional-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Biography (optional)</label>
                  <textarea id={`${fieldId}-biography-optional-${fieldIdx}`} value={form.bio} onChange={(e) => setForm({ ...form, bio: e.target.value })}
                    className="input-base h-20 resize-none" placeholder="Leave blank until a verified biography is available" />
                </div>

                <div>
                  <label htmlFor={`${fieldId}-areas-of-expertise-optional-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Areas of Expertise (optional)</label>
                  <textarea id={`${fieldId}-areas-of-expertise-optional-${fieldIdx}`} value={form.expertise_areas} onChange={(e) => setForm({ ...form, expertise_areas: e.target.value })}
                    className="input-base h-20 resize-none" placeholder={"One per line, e.g.\nMachine Learning\nCorporate Strategy"} />
                  <p className="text-xs text-slate-400 mt-1.5">One area per line.</p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor={`${fieldId}-personal-website-optional-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Personal Website (optional)</label>
                    <input id={`${fieldId}-personal-website-optional-${fieldIdx}`} type="url" value={form.website_url} onChange={(e) => setForm({ ...form, website_url: e.target.value })}
                      className="input-base" placeholder="https://..." />
                  </div>
                  <div>
                    <label htmlFor={`${fieldId}-institutional-email-optional-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Institutional Email (optional)</label>
                    <input id={`${fieldId}-institutional-email-optional-${fieldIdx}`} type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })}
                      className="input-base" placeholder="name@paii.ca" />
                  </div>
                </div>

                <div>
                  <label htmlFor={`${fieldId}-photo-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">Photo</label>
                  <div className="flex items-center gap-2">
                    <input id={`${fieldId}-photo-${fieldIdx}`} type="url" value={form.image_url} onChange={(e) => setForm({ ...form, image_url: e.target.value })}
                      placeholder="https://..." className="input-base flex-1" />
                    <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={handleUploadFile} />
                    <button type="button" onClick={() => fileRef.current?.click()} disabled={uploading}
                      className="flex-shrink-0 inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-slate-300 hover:text-navy-700 transition-colors disabled:opacity-50">
                      {uploading ? <Loader2 size={13} className="animate-spin" /> : <Upload size={13} />}
                      Upload
                    </button>
                  </div>
                  <p className="text-xs text-slate-400 mt-1.5">Leave blank to show an initials placeholder instead.</p>
                </div>

                <div>
                  <label htmlFor={`${fieldId}-linkedin-url-optional-${fieldIdx}`} className="block text-xs font-semibold text-slate-700 mb-1.5">LinkedIn URL (optional)</label>
                  <input id={`${fieldId}-linkedin-url-optional-${fieldIdx}`} type="url" value={form.linkedin_url} onChange={(e) => setForm({ ...form, linkedin_url: e.target.value })}
                    className="input-base" placeholder="https://linkedin.com/in/..." />
                </div>

                <div className="flex items-center gap-6 flex-wrap">
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={form.is_lead} onChange={(e) => setForm({ ...form, is_lead: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-300 text-navy-700 accent-navy-700 cursor-pointer" />
                    <span className="text-sm text-slate-700">{leadLabel} — show as the distinguished profile</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={form.is_visible} onChange={(e) => setForm({ ...form, is_visible: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-300 text-navy-700 accent-navy-700 cursor-pointer" />
                    <span className="text-sm text-slate-700">Visible on the public page</span>
                  </label>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <input type="checkbox" checked={form.hide_name_publicly} onChange={(e) => setForm({ ...form, hide_name_publicly: e.target.checked })}
                      className="w-4 h-4 rounded border-slate-300 text-navy-700 accent-navy-700 cursor-pointer" />
                    <span className="text-sm text-slate-700">Hide name from the public site (title still shows)</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button type="submit" disabled={saving} className="btn-primary !py-2 !text-sm disabled:opacity-60">
                    {saving ? <Loader2 size={14} className="animate-spin" /> : form.id ? "Save Changes" : "Add Member"}
                  </button>
                  <button type="button" onClick={() => setForm(null)} className="text-xs text-slate-500 hover:text-navy-700">
                    Cancel
                  </button>
                </div>
              </form>
            )}
          </div>
        );
      })}
    </div>
  );
}
