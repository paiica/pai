"use client";

// The admin's in-portal notifications (for example "Documents received" when
// a student answers a document request). Lives in the top bar; checks for
// new ones every minute and whenever the tab regains focus.

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import useSWR from "swr";
import { Bell, CheckCheck, FileText } from "lucide-react";
import { api } from "@/lib/api";
import { useAuthStore } from "@/store/auth.store";

type AdminNotification = {
  id: string;
  title: string;
  body: string;
  read: boolean;
  created_at: string;
  data?: { kind?: string; application_id?: string } | null;
};

function timeAgo(iso: string): string {
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return new Date(iso).toLocaleDateString("en-CA", { month: "short", day: "numeric" });
}

// Where clicking a notification takes the admin.
function hrefFor(n: AdminNotification): string | null {
  if (n.data?.application_id) return `/applications?open=${n.data.application_id}`;
  return null;
}

export default function NotificationBell() {
  const { accessToken } = useAuthStore();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const { data: countRes, mutate: mutateCount } = useSWR(
    accessToken ? ["/notifications/unread-count", accessToken] : null,
    ([url, t]) => api.get<any>(url, t),
    { refreshInterval: 60_000, revalidateOnFocus: true },
  );
  const unread: number = countRes?.data?.count ?? countRes?.count ?? 0;

  const { data: listRes, mutate: mutateList } = useSWR(
    accessToken && open ? ["/notifications", accessToken] : null,
    ([url, t]) => api.get<any>(url, t),
  );
  const items: AdminNotification[] = (listRes?.data ?? listRes ?? []) as AdminNotification[];

  useEffect(() => {
    if (!open) return;
    const onClick = (e: MouseEvent) => { if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => { document.removeEventListener("mousedown", onClick); document.removeEventListener("keydown", onKey); };
  }, [open]);

  async function openItem(n: AdminNotification) {
    if (!n.read) {
      await api.patch(`/notifications/${n.id}/read`, {}, accessToken!).catch(() => {});
      mutateCount(); mutateList();
    }
    const href = hrefFor(n);
    setOpen(false);
    if (href) router.push(href);
  }

  async function markAll() {
    await api.patch("/notifications/read-all", {}, accessToken!).catch(() => {});
    mutateCount(); mutateList();
  }

  return (
    <div ref={boxRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-label={unread > 0 ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
        className="relative flex items-center text-gold-400 hover:text-gold-300 transition-colors p-1"
      >
        <Bell size={14} />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1.5 min-w-[15px] h-[15px] px-1 rounded-full bg-red-500 text-white text-[9px] font-bold leading-[15px] text-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="absolute right-0 top-7 z-50 w-80 max-w-[calc(100vw-24px)] bg-white rounded-xl shadow-2xl border border-slate-200 overflow-hidden">
          <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-100">
            <p className="text-xs font-bold text-navy-900 uppercase tracking-wider">Notifications</p>
            {unread > 0 && (
              <button onClick={markAll} className="flex items-center gap-1 text-[11px] font-semibold text-navy-600 hover:text-navy-800">
                <CheckCheck size={12} /> Mark all read
              </button>
            )}
          </div>
          <div className="max-h-96 overflow-y-auto divide-y divide-slate-50">
            {!listRes ? (
              <p className="px-4 py-6 text-xs text-slate-400 text-center">Loading…</p>
            ) : items.length === 0 ? (
              <p className="px-4 py-6 text-xs text-slate-400 text-center">No notifications yet.</p>
            ) : (
              items.map((n) => (
                <button
                  key={n.id}
                  onClick={() => openItem(n)}
                  className={`w-full text-left px-4 py-3 flex gap-3 hover:bg-slate-50 transition-colors ${n.read ? "" : "bg-teal-50/50"}`}
                >
                  <div className={`w-7 h-7 rounded-lg flex items-center justify-center flex-shrink-0 ${n.read ? "bg-slate-100 text-slate-400" : "bg-teal-100 text-teal-700"}`}>
                    <FileText size={13} />
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className={`text-xs leading-snug ${n.read ? "text-slate-600" : "font-semibold text-navy-900"}`}>{n.title}</p>
                    <p className="text-[11px] text-slate-500 mt-0.5 line-clamp-2">{n.body}</p>
                    <p className="text-[10px] text-slate-400 mt-1">{timeAgo(n.created_at)}</p>
                  </div>
                  {!n.read && <span className="w-2 h-2 rounded-full bg-teal-500 mt-1.5 flex-shrink-0" aria-label="Unread" />}
                </button>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  );
}
