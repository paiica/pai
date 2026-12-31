"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import Link from "next/link";
import {
  AlertTriangle, Ban, ChevronLeft, Loader2, Maximize, MessageSquare, Mic, MicOff,
  Pause, Play, VideoOff, X,
} from "lucide-react";
import { useAuthStore } from "@/store/auth.store";
import { api } from "@/lib/api";
import { useConfirm } from "@/components/ConfirmDialog";

// Live proctoring for one exam session. Every candidate's camera is received
// browser to browser (WebRTC); the backend only relays the connection set-up
// and records warnings, pauses and terminations.

const POLL_MS = 2000;
const ANSWER_TIMEOUT_MS = 20_000;   // no answer from the candidate: offer again
const DISCONNECT_GRACE_MS = 8_000;  // briefly disconnected: give it a moment
const ICE_GATHER_TIMEOUT_MS = 3000;
const RECENT_ALERT_MS = 60_000;

interface ProctorEvent { attempt_id: string; event_type: string; severity: string | null; created_at: string }
interface ProctorAction { id: string; kind: string; message: string | null; created_by: string | null; created_at: string; acknowledged_at: string | null }
interface LiveAttempt {
  id: string; status: string; started_at: string; submitted_at: string | null;
  paused: boolean; terminated: boolean; termination_reason: string | null;
  remaining_seconds: number | null; answered: number; total_questions: number;
  score_percentage: string | number | null; passed: boolean | null;
}
interface Student {
  booking_id: string; user_id: string; name: string; email: string; extra_time_minutes: number;
  attempt: LiveAttempt | null; events: ProctorEvent[]; event_count: number; actions: ProctorAction[];
}
interface Signal { id: string; attempt_id: string; kind: string; payload: { offer_id: string; type: string; sdp: string }; created_at: string }
interface LiveData {
  server_time: string;
  session: { id: string; title: string | null; scheduled_at: string; duration_minutes: number; certification?: { title: string; acronym?: string | null } };
  students: Student[];
  signals: Signal[];
}

const EVENT_LABELS: Record<string, string> = {
  tab_switch: "Switched tab",
  focus_lost: "Left the exam window",
  fullscreen_exit: "Left full screen",
  face_missing: "Face not visible",
  noise_detected: "Noise detected",
  copy_paste: "Copy/paste attempt",
};
const eventLabel = (t: string) => EVENT_LABELS[t] ?? t.replace(/_/g, " ");

const PRESET_WARNINGS = [
  "Please keep your face fully visible to the camera.",
  "Please stay on the exam page. Leaving it is recorded.",
  "No one else may be in the room or help you during the exam.",
  "Please put away your phone, notes and any other materials.",
  "Please stop talking. The exam must be taken in silence.",
];

function formatClock(seconds: number | null) {
  if (seconds == null) return "—";
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${String(sec).padStart(2, "0")}` : `${m}:${String(sec).padStart(2, "0")}`;
}

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("en-US", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

type Phase = "not_started" | "in_exam" | "paused" | "submitted" | "terminated";
function phaseOf(s: Student): Phase {
  const a = s.attempt;
  if (!a) return "not_started";
  if (a.terminated) return "terminated";
  if (a.status !== "in_progress") return "submitted";
  return a.paused ? "paused" : "in_exam";
}
const PHASE_LABEL: Record<Phase, string> = {
  not_started: "Not started", in_exam: "In exam", paused: "Paused", submitted: "Submitted", terminated: "Terminated",
};
const PHASE_BADGE: Record<Phase, string> = {
  not_started: "badge-slate", in_exam: "badge-green", paused: "badge-amber", submitted: "badge-blue", terminated: "badge-red",
};

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener("icegatheringstatechange", check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

// ── Video connections ───────────────────────────────────────────────────────

type ConnState = "connecting" | "connected" | "failed";
interface Peer { pc: RTCPeerConnection; offerId: string; offeredAt: number; badSince: number | null }

function useCandidateVideo(token: string | null) {
  const peers = useRef(new Map<string, Peer>());
  // Offers still being prepared, so a poll that lands meanwhile doesn't start
  // a second one for the same candidate.
  const pending = useRef(new Set<string>());
  const iceServers = useRef<RTCIceServer[] | null>(null);
  const [streams, setStreams] = useState<Record<string, MediaStream>>({});
  const [states, setStates] = useState<Record<string, ConnState>>({});

  const setState = (attemptId: string, s: ConnState) => setStates((prev) => (prev[attemptId] === s ? prev : { ...prev, [attemptId]: s }));

  const close = useCallback((attemptId: string) => {
    peers.current.get(attemptId)?.pc.close();
    peers.current.delete(attemptId);
    setStreams((prev) => { if (!prev[attemptId]) return prev; const n = { ...prev }; delete n[attemptId]; return n; });
  }, []);

  const offer = useCallback(async (attemptId: string) => {
    if (pending.current.has(attemptId)) return;
    pending.current.add(attemptId);
    try {
      await makeOffer(attemptId);
    } finally {
      pending.current.delete(attemptId);
    }
  }, [token, close]);

  const makeOffer = async (attemptId: string) => {
    if (!iceServers.current) {
      try {
        const res: any = await api.get(`/proctoring/ice-servers`, token ?? undefined);
        iceServers.current = (res?.data ?? res)?.ice_servers ?? [];
      } catch {
        iceServers.current = [{ urls: "stun:stun.l.google.com:19302" }];
      }
    }
    close(attemptId);
    const pc = new RTCPeerConnection({ iceServers: iceServers.current! });
    const offerId = crypto.randomUUID();
    const peer: Peer = { pc, offerId, offeredAt: Date.now(), badSince: null };
    peers.current.set(attemptId, peer);
    setState(attemptId, "connecting");

    pc.addTransceiver("video", { direction: "recvonly" });
    pc.addTransceiver("audio", { direction: "recvonly" });
    pc.ontrack = (e) => {
      const stream = e.streams[0] ?? new MediaStream([e.track]);
      setStreams((prev) => {
        const current = prev[attemptId];
        if (current === stream) return prev;
        if (current && !e.streams[0]) { current.addTrack(e.track); return { ...prev }; }
        return { ...prev, [attemptId]: stream };
      });
    };
    pc.onconnectionstatechange = () => {
      if (peers.current.get(attemptId)?.pc !== pc) return;
      const s = pc.connectionState;
      if (s === "connected") { peer.badSince = null; setState(attemptId, "connected"); }
      else if (s === "failed" || s === "disconnected") { peer.badSince ??= Date.now(); setState(attemptId, s === "failed" ? "failed" : "connecting"); }
    };

    try {
      await pc.setLocalDescription(await pc.createOffer());
      await waitForIce(pc);
      await api.post(`/proctoring/admin/attempts/${attemptId}/signals`, {
        kind: "offer",
        payload: { offer_id: offerId, type: "offer", sdp: pc.localDescription?.sdp ?? "" },
      }, token ?? undefined);
    } catch {
      setState(attemptId, "failed");
    }
  };

  // Called on every poll with the attempts that are live right now.
  const sync = useCallback((liveAttemptIds: string[], signals: Signal[]) => {
    const live = new Set(liveAttemptIds);
    for (const id of [...peers.current.keys()]) if (!live.has(id)) close(id);

    for (const s of signals) {
      const peer = peers.current.get(s.attempt_id);
      if (!peer || s.kind !== "answer" || s.payload.offer_id !== peer.offerId) continue;
      if (peer.pc.signalingState !== "have-local-offer") continue;
      peer.pc.setRemoteDescription({ type: "answer", sdp: s.payload.sdp }).catch(() => setState(s.attempt_id, "failed"));
    }

    const now = Date.now();
    for (const id of live) {
      const peer = peers.current.get(id);
      if (!peer) { offer(id); continue; }
      const unanswered = peer.pc.signalingState === "have-local-offer" && now - peer.offeredAt > ANSWER_TIMEOUT_MS;
      const broken = peer.badSince != null && now - peer.badSince > DISCONNECT_GRACE_MS;
      if (unanswered || broken || peer.pc.connectionState === "closed") offer(id);
    }
  }, [close, offer]);

  useEffect(() => () => { peers.current.forEach(({ pc }) => pc.close()); peers.current.clear(); }, []);

  const reconnect = useCallback((attemptId: string) => { offer(attemptId); }, [offer]);

  return { streams, states, sync, reconnect };
}

function VideoView({ stream, muted, className }: { stream: MediaStream | undefined; muted: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (ref.current && ref.current.srcObject !== (stream ?? null)) ref.current.srcObject = stream ?? null;
  }, [stream]);
  return <video ref={ref} autoPlay playsInline muted={muted} className={className} />;
}

// ── Page ────────────────────────────────────────────────────────────────────

export default function LiveProctorPage() {
  const { sessionId } = useParams<{ sessionId: string }>();
  const { accessToken } = useAuthStore();
  const [data, setData] = useState<LiveData | null>(null);
  const [error, setError] = useState("");
  const [fetchedAt, setFetchedAt] = useState(Date.now());
  const [, setTick] = useState(0);
  const [focusId, setFocusId] = useState<string | null>(null);
  const cursor = useRef<string | undefined>(undefined);
  const seenSignals = useRef(new Set<string>());
  const video = useCandidateVideo(accessToken);
  const { sync } = video;

  const load = useCallback(async () => {
    if (!accessToken) return;
    try {
      const q = cursor.current ? `?since=${encodeURIComponent(cursor.current)}` : "";
      const res: any = await api.get(`/proctoring/admin/sessions/${sessionId}/live${q}`, accessToken);
      const d: LiveData = res?.data ?? res;
      cursor.current = new Date(new Date(d.server_time).getTime() - 10_000).toISOString();
      const fresh = (d.signals ?? []).filter((s) => !seenSignals.current.has(s.id));
      fresh.forEach((s) => seenSignals.current.add(s.id));
      setData(d);
      setFetchedAt(Date.now());
      setError("");
      sync(d.students.filter((s) => s.attempt?.status === "in_progress").map((s) => s.attempt!.id), fresh);
    } catch (e: any) {
      setError(e?.message ?? "Couldn't load the live session");
    }
  }, [accessToken, sessionId, sync]);

  useEffect(() => {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;
    const run = async () => { await load(); if (!stopped) timer = setTimeout(run, POLL_MS); };
    run();
    return () => { stopped = true; clearTimeout(timer); };
  }, [load]);

  // Smooth countdowns between polls.
  useEffect(() => { const id = setInterval(() => setTick((t) => t + 1), 1000); return () => clearInterval(id); }, []);

  const students = data?.students ?? [];
  const counts = useMemo(() => {
    const c: Record<Phase, number> = { not_started: 0, in_exam: 0, paused: 0, submitted: 0, terminated: 0 };
    students.forEach((s) => { c[phaseOf(s)]++; });
    return c;
  }, [students]);
  const focused = students.find((s) => s.booking_id === focusId) ?? null;

  const remainingNow = (s: Student) => {
    const a = s.attempt;
    if (!a || a.remaining_seconds == null) return null;
    return a.paused ? a.remaining_seconds : a.remaining_seconds - (Date.now() - fetchedAt) / 1000;
  };

  if (!data) {
    return (
      <div className="flex items-center justify-center py-24 text-slate-500 gap-2">
        {error ? <p className="text-red-400 text-sm">{error}</p> : <><Loader2 size={18} className="animate-spin" /> Loading live session…</>}
      </div>
    );
  }

  const title = data.session.title || data.session.certification?.title || "Exam session";

  return (
    <div className="space-y-5">
      <div className="flex items-start gap-3 flex-wrap">
        <Link href={`/sessions/${sessionId}`} className="mt-1 text-slate-500 hover:text-white transition-colors p-1 rounded-lg hover:bg-slate-800" aria-label="Back to session">
          <ChevronLeft size={20} />
        </Link>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="page-title">Live proctoring</h1>
            <span className="flex items-center gap-1.5 text-xs text-red-300">
              <span className="w-2 h-2 rounded-full bg-red-500 animate-pulse" /> Live
            </span>
          </div>
          <p className="text-slate-500 text-sm mt-1">
            {data.session.certification?.acronym && <span className="text-brand-400 font-medium mr-1.5">{data.session.certification.acronym}</span>}
            {title} · {new Date(data.session.scheduled_at).toLocaleString("en-US", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} · {data.session.duration_minutes} min
          </p>
        </div>
        <div className="flex items-center gap-2 text-xs flex-wrap">
          <span className="badge badge-green">{counts.in_exam} in exam</span>
          {counts.paused > 0 && <span className="badge badge-amber">{counts.paused} paused</span>}
          <span className="badge badge-slate">{counts.not_started} not started</span>
          <span className="badge badge-blue">{counts.submitted} submitted</span>
          {counts.terminated > 0 && <span className="badge badge-red">{counts.terminated} terminated</span>}
        </div>
      </div>

      {error && <p className="text-red-400 text-xs">{error} (retrying)</p>}

      {students.length === 0 ? (
        <div className="card p-10 text-center text-slate-500 text-sm">No students are booked into this session.</div>
      ) : (
        <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 2xl:grid-cols-4">
          {students.map((s) => {
            const phase = phaseOf(s);
            const latest = s.events[0];
            const recentAlert = latest && Date.now() - new Date(latest.created_at).getTime() < RECENT_ALERT_MS;
            const conn = s.attempt ? video.states[s.attempt.id] : undefined;
            const stream = s.attempt ? video.streams[s.attempt.id] : undefined;
            const pendingWarnings = s.actions.filter((a) => a.kind === "warning" && !a.acknowledged_at).length;
            return (
              <button
                key={s.booking_id}
                type="button"
                onClick={() => setFocusId(s.booking_id)}
                className={`card p-0 overflow-hidden text-left transition-all hover:border-slate-600 ${recentAlert && phase === "in_exam" ? "ring-2 ring-red-500/70" : ""}`}
              >
                <div className="relative aspect-video bg-black">
                  {phase === "in_exam" || phase === "paused" ? (
                    <>
                      <VideoView stream={stream} muted className="w-full h-full object-cover" />
                      {!stream && (
                        <div className="absolute inset-0 flex flex-col items-center justify-center text-slate-500 text-xs gap-1">
                          {conn === "failed" ? <><VideoOff size={18} /> Can&apos;t reach camera, retrying…</> : <><Loader2 size={16} className="animate-spin" /> Connecting camera…</>}
                        </div>
                      )}
                    </>
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-slate-600 text-xs">
                      {phase === "not_started" ? "Hasn't started yet" : phase === "terminated" ? "Exam terminated" : "Exam submitted"}
                    </div>
                  )}
                  {phase === "paused" && (
                    <div className="absolute top-2 left-2 flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-500/90 text-black text-[11px] font-semibold"><Pause size={11} /> Paused</div>
                  )}
                  {s.event_count > 0 && (
                    <div className={`absolute top-2 right-2 flex items-center gap-1 px-2 py-0.5 rounded-md text-[11px] font-semibold ${recentAlert ? "bg-red-600 text-white" : "bg-black/60 text-red-300"}`}>
                      <AlertTriangle size={11} /> {s.event_count}
                    </div>
                  )}
                </div>
                <div className="px-3 py-2.5 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-white text-sm font-medium truncate">{s.name}</p>
                    <span className={`badge ${PHASE_BADGE[phase]} shrink-0`}>{PHASE_LABEL[phase]}</span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-slate-500">
                    <span>
                      {s.attempt ? `${s.attempt.answered}/${s.attempt.total_questions} answered` : s.email}
                    </span>
                    {s.attempt?.status === "in_progress" && <span className="font-mono text-slate-300">{formatClock(remainingNow(s))}</span>}
                  </div>
                  {recentAlert && phase === "in_exam" && <p className="text-[11px] text-red-400 truncate">{eventLabel(latest.event_type)} · {timeOf(latest.created_at)}</p>}
                  {pendingWarnings > 0 && <p className="text-[11px] text-amber-300">Warning not yet acknowledged</p>}
                </div>
              </button>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-slate-600">
        Cameras connect directly from each student&apos;s browser. If a camera keeps failing to connect on a school or office network, a relay (TURN) server needs to be set up for the backend.
      </p>

      {focused && (
        <FocusView
          student={focused}
          stream={focused.attempt ? video.streams[focused.attempt.id] : undefined}
          conn={focused.attempt ? video.states[focused.attempt.id] : undefined}
          remaining={remainingNow(focused)}
          token={accessToken}
          onClose={() => setFocusId(null)}
          onChanged={load}
          onReconnect={() => focused.attempt && video.reconnect(focused.attempt.id)}
        />
      )}
    </div>
  );
}

// ── One candidate, full screen ──────────────────────────────────────────────

function FocusView({
  student, stream, conn, remaining, token, onClose, onChanged, onReconnect,
}: {
  student: Student; stream: MediaStream | undefined; conn: ConnState | undefined; remaining: number | null;
  token: string | null; onClose: () => void; onChanged: () => void; onReconnect: () => void;
}) {
  const confirm = useConfirm();
  const stageRef = useRef<HTMLDivElement>(null);
  const [muted, setMuted] = useState(true);
  const [warning, setWarning] = useState("");
  const [pauseMessage, setPauseMessage] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const phase = phaseOf(student);
  const attempt = student.attempt;
  const live = attempt?.status === "in_progress";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape" && !document.fullscreenElement) onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function act(kind: "warn" | "pause" | "resume" | "terminate", body: Record<string, unknown>, done: string) {
    if (!attempt) return;
    setBusy(kind);
    setNotice(null);
    try {
      await api.post(`/proctoring/admin/attempts/${attempt.id}/${kind}`, body, token ?? undefined);
      setNotice({ ok: true, text: done });
      onChanged();
      return true;
    } catch (e: any) {
      setNotice({ ok: false, text: e?.message ?? "That didn't work. Please try again." });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function sendWarning() {
    if (!warning.trim()) return;
    if (await act("warn", { message: warning.trim() }, "Warning sent. It stays on the student's screen until they acknowledge it.")) setWarning("");
  }

  async function terminate() {
    if (!reason.trim()) { setNotice({ ok: false, text: "Please enter the reason for ending this exam." }); return; }
    const ok = await confirm({
      title: `End ${student.name}'s exam?`,
      description: "The exam ends immediately and is recorded as failed. It counts as one of the student's attempts. This can't be undone here; an admin can still correct the result later with a score override.",
      danger: true,
      confirmLabel: "End exam",
    });
    if (!ok) return;
    if (await act("terminate", { reason: reason.trim() }, "Exam ended.")) setReason("");
  }

  const timeline = useMemo(() => {
    const items = [
      ...student.events.map((e) => ({ at: e.created_at, kind: "event" as const, text: eventLabel(e.event_type), severity: e.severity })),
      ...student.actions.map((a) => ({
        at: a.created_at,
        kind: "action" as const,
        text: a.kind === "warning" ? `Warning sent: "${a.message}"${a.acknowledged_at ? " (acknowledged)" : ""}`
          : a.kind === "pause" ? `Paused${a.message ? `: "${a.message}"` : ""}`
          : a.kind === "resume" ? "Resumed"
          : `Terminated: "${a.message}"`,
        severity: null,
      })),
    ];
    return items.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
  }, [student.events, student.actions]);

  return (
    <div className="fixed inset-0 z-50 bg-black/90 flex flex-col lg:flex-row" role="dialog" aria-modal="true" aria-label={`Proctoring ${student.name}`}>
      {/* Camera */}
      <div ref={stageRef} className="relative flex-1 min-h-[45vh] bg-black flex items-center justify-center">
        {live && stream ? (
          <VideoView stream={stream} muted={muted} className="w-full h-full object-contain" />
        ) : (
          <div className="text-slate-500 text-sm flex flex-col items-center gap-2">
            {live ? (conn === "failed" ? <><VideoOff size={24} /> Can&apos;t reach the camera.</> : <><Loader2 size={20} className="animate-spin" /> Connecting camera…</>)
              : phase === "not_started" ? "This student hasn't started the exam yet."
              : phase === "terminated" ? "This exam was terminated." : "This student has submitted their exam."}
            {live && conn === "failed" && <button type="button" onClick={onReconnect} className="btn-ghost text-xs mt-1">Try again</button>}
          </div>
        )}
        <div className="absolute top-3 left-3 flex items-center gap-2">
          <span className={`badge ${PHASE_BADGE[phase]}`}>{PHASE_LABEL[phase]}</span>
          {live && <span className="badge badge-slate font-mono">{formatClock(remaining)} left</span>}
        </div>
        <div className="absolute bottom-3 left-3 flex items-center gap-2">
          {live && stream && (
            <button type="button" onClick={() => setMuted((m) => !m)} className="btn-ghost text-xs bg-black/60" title={muted ? "Listen to the student's microphone" : "Mute"}>
              {muted ? <MicOff size={14} /> : <Mic size={14} />} {muted ? "Sound off" : "Sound on"}
            </button>
          )}
          <button type="button" onClick={() => (document.fullscreenElement ? document.exitFullscreen() : stageRef.current?.requestFullscreen())?.catch(() => {})} className="btn-ghost text-xs bg-black/60">
            <Maximize size={14} /> Full screen
          </button>
        </div>
      </div>

      {/* Details and actions */}
      <aside className="w-full lg:w-[380px] shrink-0 bg-slate-950 border-l border-slate-800 overflow-y-auto p-5 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-white font-semibold truncate">{student.name}</p>
            <p className="text-slate-500 text-xs truncate">{student.email}</p>
            {attempt && (
              <p className="text-slate-400 text-xs mt-1">
                {attempt.answered}/{attempt.total_questions} answered
                {student.extra_time_minutes > 0 && ` · ${student.extra_time_minutes} min extra time`}
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="p-1.5 rounded-lg text-slate-500 hover:text-white hover:bg-slate-800" aria-label="Close">
            <X size={18} />
          </button>
        </div>

        {notice && <p className={`text-xs ${notice.ok ? "text-emerald-400" : "text-red-400"}`}>{notice.text}</p>}

        {live ? (
          <>
            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1.5"><MessageSquare size={13} /> Send a warning</h2>
              <div className="flex flex-wrap gap-1.5">
                {PRESET_WARNINGS.map((p) => (
                  <button key={p} type="button" onClick={() => setWarning(p)} className="text-[11px] px-2 py-1 rounded-lg border border-slate-700 text-slate-300 hover:border-slate-500 text-left">
                    {p}
                  </button>
                ))}
              </div>
              <textarea value={warning} onChange={(e) => setWarning(e.target.value)} rows={3} maxLength={1000}
                placeholder="Message shown on the student's exam screen"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-brand-500" />
              <button type="button" onClick={sendWarning} disabled={!warning.trim() || !!busy} className="btn-primary w-full justify-center">
                {busy === "warn" ? <Loader2 size={14} className="animate-spin" /> : <AlertTriangle size={14} />} Send warning
              </button>
            </section>

            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wide flex items-center gap-1.5"><Pause size={13} /> Pause</h2>
              {attempt!.paused ? (
                <>
                  <p className="text-xs text-amber-300">The exam is paused. The student&apos;s timer is stopped and they can&apos;t answer.</p>
                  <button type="button" onClick={() => act("resume", {}, "Exam resumed. The paused time was given back.")} disabled={!!busy} className="btn-primary w-full justify-center">
                    {busy === "resume" ? <Loader2 size={14} className="animate-spin" /> : <Play size={14} />} Resume exam
                  </button>
                </>
              ) : (
                <>
                  <input value={pauseMessage} onChange={(e) => setPauseMessage(e.target.value)} maxLength={1000}
                    placeholder="Optional message, e.g. Please show me your desk"
                    className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-brand-500" />
                  <button type="button" onClick={async () => { if (await act("pause", { message: pauseMessage.trim() || undefined }, "Exam paused. The student's timer is stopped.")) setPauseMessage(""); }} disabled={!!busy} className="btn-ghost w-full justify-center">
                    {busy === "pause" ? <Loader2 size={14} className="animate-spin" /> : <Pause size={14} />} Pause exam
                  </button>
                </>
              )}
            </section>

            <section className="space-y-2">
              <h2 className="text-xs font-semibold text-red-400 uppercase tracking-wide flex items-center gap-1.5"><Ban size={13} /> End exam</h2>
              <textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={2} maxLength={1000}
                placeholder="Reason (shown to the student and kept on the record)"
                className="w-full px-3 py-2 bg-slate-900 border border-slate-700 rounded-xl text-white placeholder-slate-500 text-sm focus:outline-none focus:border-red-500" />
              <button type="button" onClick={terminate} disabled={!!busy} className="btn-danger w-full justify-center">
                {busy === "terminate" ? <Loader2 size={14} className="animate-spin" /> : <Ban size={14} />} End exam now
              </button>
            </section>
          </>
        ) : attempt?.terminated ? (
          <p className="text-sm text-red-300">Terminated: {attempt.termination_reason}</p>
        ) : null}

        <section className="space-y-2">
          <h2 className="text-xs font-semibold text-slate-400 uppercase tracking-wide">Timeline</h2>
          {timeline.length === 0 ? (
            <p className="text-xs text-slate-600">Nothing recorded yet.</p>
          ) : (
            <ul className="space-y-1.5">
              {timeline.map((t, i) => (
                <li key={i} className="flex gap-2 text-xs">
                  <span className="text-slate-600 font-mono shrink-0">{timeOf(t.at)}</span>
                  <span className={t.kind === "action" ? "text-sky-300" : t.severity === "critical" ? "text-red-400" : "text-amber-300"}>{t.text}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
      </aside>
    </div>
  );
}
