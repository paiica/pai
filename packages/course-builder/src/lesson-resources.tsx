"use client";

import { useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Trash2, Download, Upload, Loader2, Paperclip,
} from "lucide-react";
import { cn } from "./utils";
import { api, API_BASE } from "./adapter";
import { useConfirm } from "./confirm-dialog";
import type { LessonResource } from "./types";

export function LessonResourcesEditor({ lessonRoot, token }: { lessonRoot: string; token: string }) {
  const confirm = useConfirm();
  const { data: resourcesRaw, mutate } = useSWR(
    token && lessonRoot ? [`${lessonRoot}/resources`, token] as const : null,
    ([url, t]) => api.get<any>(url, t)
  );
  const resources: LessonResource[] = (() => {
    const d = (resourcesRaw as any)?.data ?? resourcesRaw;
    return Array.isArray(d) ? d : [];
  })();
  const [uploading, setUploading] = useState(false);
  

  async function uploadFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const files = Array.from(e.target.files ?? []);
    if (!files.length) return;
    e.target.value = "";
    setUploading(true);
    try {
      for (const file of files) {
        const formData = new FormData();
        formData.append("file", file);
        const res = await fetch(`${API_BASE}/uploads/local?purpose=lesson_attachment`, {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        });
        if (!res.ok) throw new Error(`Upload failed: ${res.status}`);
        const data = await res.json();
        const fileUrl: string = data?.url ?? data?.data?.url;
        if (!fileUrl) throw new Error("No URL in response");
        await api.post(`${lessonRoot}/resources`, {
          title: file.name.replace(/\.[^/.]+$/, ""),
          url: fileUrl,
          file_name: file.name,
        }, token);
      }
      toast.success(files.length > 1 ? `${files.length} resources added` : "Resource added");
      mutate();
    } catch (err: any) {
      toast.error(err?.message ?? "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  async function deleteResource(r: LessonResource) {
    if (!(await confirm({ description: `Delete "${r.title}"?`, danger: true }))) return;
    await toast.promise(
      api.delete(`${lessonRoot}/resources/${r.id}`, token).then(() => mutate()),
      { loading: "Deleting…", success: "Deleted", error: "Failed" }
    );
  }

  return (
    <div className="space-y-2">
      <p className="text-[11px] text-slate-400 -mt-1 mb-1">Files students can download before submitting — instructions, datasets, templates.</p>
      {resources.length === 0 ? (
        <p className="text-xs text-slate-400">No resources yet.</p>
      ) : (
        <div className="space-y-1.5">
          {resources.map((r) => (
            <div key={r.id} className="flex items-center gap-3 p-2.5 bg-slate-50 rounded-lg border border-slate-200">
              <div className="w-7 h-7 rounded-lg bg-navy-100 flex items-center justify-center flex-shrink-0">
                <Paperclip size={12} className="text-navy-600" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-xs font-medium text-slate-800 truncate">{r.title}</p>
              </div>
              <a href={r.url} target="_blank" rel="noreferrer" className="p-1.5 rounded hover:bg-slate-200 text-slate-400 hover:text-navy-700" title="Download">
                <Download size={13} />
              </a>
              <button onClick={() => deleteResource(r)} className="p-1.5 rounded hover:bg-red-50 text-slate-400 hover:text-red-600" title="Delete">
                <Trash2 size={13} />
              </button>
            </div>
          ))}
        </div>
      )}
      <label className={cn("btn-outline !py-1.5 !px-3 !text-xs w-fit cursor-pointer", uploading && "opacity-60 pointer-events-none")}>
        {uploading ? <Loader2 size={12} className="animate-spin" /> : <Upload size={12} />} Add Resource
        <input type="file" multiple className="hidden" onChange={uploadFiles} disabled={uploading} />
      </label>
    </div>
  );
}

