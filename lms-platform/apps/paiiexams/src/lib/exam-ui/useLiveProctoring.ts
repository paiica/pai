"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";

// Live proctoring, student side. Every few seconds the exam room asks the
// backend for the proctor's warnings, whether the exam is paused or was
// ended, and any new video connection offers. Each offer is answered with
// this candidate's camera (and microphone, if allowed), so the proctor's
// browser receives the video directly; the backend only relays the set-up.

const POLL_MS = 3000;
const ICE_GATHER_TIMEOUT_MS = 3000;

export interface ProctorWarning { id: string; message: string | null; created_at: string }

interface InboxSignal { id: string; proctor_id: string; kind: string; payload: { offer_id: string; type: string; sdp: string }; created_at: string }

interface Inbox {
  server_time: string;
  status: string;
  paused: boolean;
  pause_message: string | null;
  terminated: boolean;
  termination_reason: string | null;
  remaining_seconds: number | null;
  warnings: ProctorWarning[];
  signals: InboxSignal[];
}

function waitForIce(pc: RTCPeerConnection): Promise<void> {
  if (pc.iceGatheringState === "complete") return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => { pc.removeEventListener("icegatheringstatechange", check); clearTimeout(timer); resolve(); };
    const check = () => { if (pc.iceGatheringState === "complete") done(); };
    const timer = setTimeout(done, ICE_GATHER_TIMEOUT_MS);
    pc.addEventListener("icegatheringstatechange", check);
  });
}

export function useLiveProctoring(opts: {
  attemptId: string | undefined;
  token: string | null;
  active: boolean;
  camera: MediaStream | null;
}) {
  const { attemptId, token, active, camera } = opts;
  const [paused, setPaused] = useState(false);
  const [pauseMessage, setPauseMessage] = useState<string | null>(null);
  const [terminated, setTerminated] = useState<{ reason: string | null } | null>(null);
  const [warnings, setWarnings] = useState<ProctorWarning[]>([]);
  const [watched, setWatched] = useState(false);
  const [resumeRemaining, setResumeRemaining] = useState<{ seconds: number; at: number } | null>(null);

  const peers = useRef(new Map<string, { pc: RTCPeerConnection; offerId: string }>());
  const seenSignals = useRef(new Set<string>());
  const cursor = useRef<string | undefined>(undefined);
  const iceServers = useRef<RTCIceServer[] | null>(null);
  const microphone = useRef<MediaStream | null>(null);
  const cameraRef = useRef<MediaStream | null>(camera);
  const pausedRef = useRef(false);
  const acked = useRef(new Set<string>());
  cameraRef.current = camera;

  const refreshWatched = useCallback(() => {
    setWatched([...peers.current.values()].some(({ pc }) => pc.connectionState === "connected"));
  }, []);

  const getIceServers = useCallback(async (): Promise<RTCIceServer[]> => {
    if (iceServers.current) return iceServers.current;
    try {
      const res: any = await api.get(`/proctoring/ice-servers`, token ?? undefined);
      iceServers.current = (res?.data ?? res)?.ice_servers ?? [];
    } catch {
      iceServers.current = [{ urls: "stun:stun.l.google.com:19302" }];
    }
    return iceServers.current!;
  }, [token]);

  const getMicrophone = useCallback(async () => {
    if (microphone.current) return microphone.current;
    try {
      microphone.current = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
    } catch {
      microphone.current = null; // video only
    }
    return microphone.current;
  }, []);

  const answerOffer = useCallback(async (signal: InboxSignal) => {
    const cam = cameraRef.current;
    if (!cam || !attemptId) return false; // camera not ready yet: the proctor retries
    const existing = peers.current.get(signal.proctor_id);
    if (existing?.offerId === signal.payload.offer_id) return true;
    existing?.pc.close();

    const pc = new RTCPeerConnection({ iceServers: await getIceServers() });
    peers.current.set(signal.proctor_id, { pc, offerId: signal.payload.offer_id });
    pc.addEventListener("connectionstatechange", () => {
      if (pc.connectionState === "failed" || pc.connectionState === "closed") {
        if (peers.current.get(signal.proctor_id)?.pc === pc) peers.current.delete(signal.proctor_id);
      }
      refreshWatched();
    });
    cam.getVideoTracks().forEach((t) => pc.addTrack(t, cam));
    const mic = await getMicrophone();
    mic?.getAudioTracks().forEach((t) => pc.addTrack(t, mic));

    try {
      await pc.setRemoteDescription({ type: "offer", sdp: signal.payload.sdp });
      await pc.setLocalDescription(await pc.createAnswer());
      await waitForIce(pc);
      await api.post(`/proctoring/attempts/${attemptId}/signals`, {
        proctor_id: signal.proctor_id,
        kind: "answer",
        payload: { offer_id: signal.payload.offer_id, type: "answer", sdp: pc.localDescription?.sdp ?? "" },
      }, token ?? undefined);
    } catch {
      pc.close();
      peers.current.delete(signal.proctor_id);
    }
    return true;
  }, [attemptId, token, getIceServers, getMicrophone, refreshWatched]);

  useEffect(() => {
    if (!active || !attemptId || !token) return;
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    async function poll() {
      try {
        const q = cursor.current ? `?since=${encodeURIComponent(cursor.current)}` : "";
        const res: any = await api.get(`/proctoring/attempts/${attemptId}/inbox${q}`, token ?? undefined);
        const inbox: Inbox = res?.data ?? res;
        if (stopped) return;
        // Look back a little on the next poll (rows can commit slightly out
        // of order); repeats are skipped by id.
        cursor.current = new Date(new Date(inbox.server_time).getTime() - 10_000).toISOString();

        if (pausedRef.current && !inbox.paused && inbox.remaining_seconds != null) {
          setResumeRemaining({ seconds: inbox.remaining_seconds, at: Date.now() });
        }
        pausedRef.current = inbox.paused;
        setPaused(inbox.paused);
        setPauseMessage(inbox.pause_message);
        setWarnings((inbox.warnings ?? []).filter((w) => !acked.current.has(w.id)));
        if (inbox.terminated) setTerminated({ reason: inbox.termination_reason });

        for (const s of inbox.signals ?? []) {
          if (seenSignals.current.has(s.id) || s.kind !== "offer") continue;
          if (await answerOffer(s)) seenSignals.current.add(s.id);
        }
      } catch {
        // Network blip: try again on the next tick.
      }
      if (!stopped) timer = setTimeout(poll, POLL_MS);
    }
    poll();
    return () => { stopped = true; clearTimeout(timer); };
  }, [active, attemptId, token, answerOffer]);

  // Close every connection and the microphone when the exam room goes away.
  useEffect(() => () => {
    peers.current.forEach(({ pc }) => pc.close());
    peers.current.clear();
    microphone.current?.getTracks().forEach((t) => t.stop());
  }, []);

  const acknowledge = useCallback(async (warningId: string) => {
    acked.current.add(warningId);
    setWarnings((w) => w.filter((x) => x.id !== warningId));
    if (!attemptId) return;
    await api.post(`/proctoring/attempts/${attemptId}/warnings/${warningId}/ack`, {}, token ?? undefined).catch(() => {});
  }, [attemptId, token]);

  return { paused, pauseMessage, terminated, warnings, acknowledge, watched, resumeRemaining };
}
