"use client";

import { useState, useId } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Activity, Loader2, Plus, Trash2, Eye, EyeOff, FlaskConical } from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api, ApiError } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

type Component = { id: string; name: string; status: string; sort_order: number };
type Incident = {
  id: string; title: string; severity: string; is_tabletop_exercise: boolean; is_public: boolean;
  public_summary: string; internal_description: string; internal_root_cause: string; internal_remediation: string;
  detected_at: string; resolved_at: string | null;
};

const COMPONENT_STATUSES = ["operational", "degraded", "outage"];
const COMPONENT_STYLES: Record<string, string> = {
  operational: "bg-emerald-50 text-emerald-700 border-emerald-200",
  degraded: "bg-amber-50 text-amber-700 border-amber-200",
  outage: "bg-red-50 text-red-700 border-red-200",
};

function fetcher(url: string, token: string) {
  return api.get<{ data: any }>(url, token).then((r) => r.data);
}

function emptyIncidentForm() {
  return {
    title: "", severity: "low", is_tabletop_exercise: false, is_public: false,
    public_summary: "", internal_description: "", internal_root_cause: "", internal_remediation: "",
    detected_at: new Date().toISOString().slice(0, 16), resolved_at: "",
  };
}

export default function StatusCompliancePage() {
  const fieldId = useId();
  const confirm = useConfirm();
  const { accessToken, refreshTokens } = useAuthStore();
  const { data: components, mutate: mutateComponents } = useSWR<Component[]>(
    accessToken ? ["/status/components", accessToken] : null, ([url, t]: [string, string]) => fetcher(url, t)
  );
  const { data: incidents, mutate: mutateIncidents } = useSWR<Incident[]>(
    accessToken ? ["/incidents", accessToken] : null, ([url, t]: [string, string]) => fetcher(url, t)
  );

  const [newComponentName, setNewComponentName] = useState("");
  const [incidentForm, setIncidentForm] = useState<ReturnType<typeof emptyIncidentForm> | null>(null);
  const [saving, setSaving] = useState(false);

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

  async function addComponent() {
    if (!newComponentName.trim()) return;
    try {
      await callWithRefresh((token) => api.post<any>("/status/components", { name: newComponentName.trim(), sort_order: components?.length ?? 0 }, token));
      setNewComponentName("");
      await mutateComponents();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to add component");
    }
  }

  async function setComponentStatus(c: Component, status: string) {
    try {
      await callWithRefresh((token) => api.patch<any>(`/status/components/${c.id}`, { status }, token));
      await mutateComponents();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  async function removeComponent(c: Component) {
    if (!(await confirm({ description: `Remove "${c.name}" from the status page?`, danger: true }))) return;
    try {
      await callWithRefresh((token) => api.delete<any>(`/status/components/${c.id}`, token));
      await mutateComponents();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to remove");
    }
  }

  async function saveIncident(e: React.FormEvent) {
    e.preventDefault();
    if (!incidentForm) return;
    setSaving(true);
    try {
      await callWithRefresh((token) => api.post<any>("/incidents", {
        ...incidentForm,
        detected_at: new Date(incidentForm.detected_at).toISOString(),
        resolved_at: incidentForm.resolved_at ? new Date(incidentForm.resolved_at).toISOString() : null,
      }, token));
      toast.success("Logged");
      setIncidentForm(null);
      await mutateIncidents();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to log incident");
    } finally {
      setSaving(false);
    }
  }

  async function togglePublic(inc: Incident) {
    try {
      await callWithRefresh((token) => api.patch<any>(`/incidents/${inc.id}`, { is_public: !inc.is_public }, token));
      await mutateIncidents();
    } catch (err: any) {
      toast.error(err.message ?? "Failed to update");
    }
  }

  return (
    <div className="p-8 max-w-4xl mx-auto">
      <div className="mb-6">
        <div className="flex items-center gap-2 mb-1">
          <Activity size={20} className="text-navy-600" />
          <h1 className="text-2xl font-display font-black text-navy-900">Status &amp; Incidents</h1>
        </div>
        <p className="text-slate-500 text-sm">
          Manage the public status page's components, and log incidents and tabletop exercises for the internal record.
        </p>
      </div>

      <div className="card p-6 mb-6">
        <h2 className="font-semibold text-navy-900 mb-4">System Components (public)</h2>
        <div className="space-y-2 mb-4">
          {components?.map((c) => (
            <div key={c.id} className="flex items-center gap-3 p-3 rounded-xl border border-slate-100 bg-slate-50/60">
              <span className="flex-1 text-sm font-semibold text-slate-800">{c.name}</span>
              {COMPONENT_STATUSES.map((s) => (
                <button key={s} type="button" onClick={() => setComponentStatus(c, s)}
                  className={`px-2.5 py-1 rounded-lg text-xs font-semibold border transition-colors ${c.status === s ? COMPONENT_STYLES[s] : "border-slate-200 bg-white text-slate-500"}`}>
                  {s}
                </button>
              ))}
              <button type="button" onClick={() => removeComponent(c)} className="text-slate-400 hover:text-red-600">
                <Trash2 size={14} />
              </button>
            </div>
          ))}
          {components && components.length === 0 && <p className="text-xs text-slate-400">No components yet — add one below.</p>}
        </div>
        <div className="flex items-center gap-2">
          <input type="text" value={newComponentName} onChange={(e) => setNewComponentName(e.target.value)}
            placeholder="e.g. Backend API, Student Portal" className="input-base flex-1" />
          <button type="button" onClick={addComponent} className="btn-primary !py-2 !text-sm">
            <Plus size={14} /> Add
          </button>
        </div>
      </div>

      <div className="card p-6">
        <div className="flex items-center justify-between mb-4">
          <h2 className="font-semibold text-navy-900">Incident Log</h2>
          {!incidentForm && (
            <button type="button" onClick={() => setIncidentForm(emptyIncidentForm())}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-white text-xs font-semibold text-slate-600 hover:border-navy-300">
              <Plus size={13} /> Log Entry
            </button>
          )}
        </div>

        {incidentForm && (
          <form onSubmit={saveIncident} className="space-y-3 mb-5 p-4 rounded-xl border border-slate-200 bg-slate-50/60">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input type="text" required value={incidentForm.title} onChange={(e) => setIncidentForm({ ...incidentForm, title: e.target.value })}
                placeholder="Title" className="input-base" />
              <select value={incidentForm.severity} onChange={(e) => setIncidentForm({ ...incidentForm, severity: e.target.value })} className="input-base">
                {["critical", "high", "medium", "low"].map((s) => <option key={s} value={s}>{s}</option>)}
              </select>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label htmlFor={`${fieldId}-detected-at`} className="block text-xs font-semibold text-slate-700 mb-1">Detected at</label>
                <input id={`${fieldId}-detected-at`} type="datetime-local" value={incidentForm.detected_at} onChange={(e) => setIncidentForm({ ...incidentForm, detected_at: e.target.value })} className="input-base" />
              </div>
              <div>
                <label htmlFor={`${fieldId}-resolved-at-optional`} className="block text-xs font-semibold text-slate-700 mb-1">Resolved at (optional)</label>
                <input id={`${fieldId}-resolved-at-optional`} type="datetime-local" value={incidentForm.resolved_at} onChange={(e) => setIncidentForm({ ...incidentForm, resolved_at: e.target.value })} className="input-base" />
              </div>
            </div>
            <textarea value={incidentForm.internal_description} onChange={(e) => setIncidentForm({ ...incidentForm, internal_description: e.target.value })}
              placeholder="What happened (internal)" className="input-base h-16 resize-none" />
            <textarea value={incidentForm.internal_root_cause} onChange={(e) => setIncidentForm({ ...incidentForm, internal_root_cause: e.target.value })}
              placeholder="Root cause (internal)" className="input-base h-16 resize-none" />
            <textarea value={incidentForm.internal_remediation} onChange={(e) => setIncidentForm({ ...incidentForm, internal_remediation: e.target.value })}
              placeholder="Remediation / what prevents recurrence (internal)" className="input-base h-16 resize-none" />
            <div className="flex items-center gap-6">
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input type="checkbox" checked={incidentForm.is_tabletop_exercise} onChange={(e) => setIncidentForm({ ...incidentForm, is_tabletop_exercise: e.target.checked })} />
                Tabletop exercise (not a real incident)
              </label>
              <label className="flex items-center gap-2 cursor-pointer text-sm">
                <input type="checkbox" checked={incidentForm.is_public} onChange={(e) => setIncidentForm({ ...incidentForm, is_public: e.target.checked })} />
                Show on public status page
              </label>
            </div>
            {incidentForm.is_public && (
              <textarea value={incidentForm.public_summary} onChange={(e) => setIncidentForm({ ...incidentForm, public_summary: e.target.value })}
                placeholder="Public summary (shown on the status page — keep it customer-facing)" className="input-base h-16 resize-none" />
            )}
            <div className="flex items-center gap-2">
              <button type="submit" disabled={saving} className="btn-primary !py-2 !text-sm disabled:opacity-60">
                {saving ? <Loader2 size={14} className="animate-spin" /> : "Save"}
              </button>
              <button type="button" onClick={() => setIncidentForm(null)} className="text-xs text-slate-500">Cancel</button>
            </div>
          </form>
        )}

        <div className="space-y-2">
          {incidents?.map((inc) => (
            <div key={inc.id} className="p-3 rounded-xl border border-slate-100 bg-slate-50/60">
              <div className="flex items-center gap-2 mb-1">
                {inc.is_tabletop_exercise && <span title="Tabletop exercise"><FlaskConical size={13} className="text-purple-500" /></span>}
                <span className="text-sm font-semibold text-slate-800">{inc.title}</span>
                <span className="text-xs font-semibold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">{inc.severity}</span>
                <button type="button" onClick={() => togglePublic(inc)} className="ml-auto text-slate-400 hover:text-navy-700" title={inc.is_public ? "Public — click to hide" : "Internal only — click to publish"}>
                  {inc.is_public ? <Eye size={14} /> : <EyeOff size={14} />}
                </button>
              </div>
              <div className="text-xs text-slate-400">{new Date(inc.detected_at).toLocaleString()}{inc.resolved_at ? ` — resolved ${new Date(inc.resolved_at).toLocaleString()}` : " — ongoing"}</div>
              {inc.internal_description && <p className="text-xs text-slate-600 mt-1.5">{inc.internal_description}</p>}
            </div>
          ))}
          {incidents && incidents.length === 0 && <p className="text-xs text-slate-400">No incidents logged yet.</p>}
        </div>
      </div>
    </div>
  );
}
