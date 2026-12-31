"use client";

import { useEffect, useRef, useState } from "react";
import { CameraOff } from "lucide-react";
import { cn } from "./question-types";

const API_BASE = process.env.NEXT_PUBLIC_API_URL || "http://localhost:4000/api/v1";
const SNAPSHOT_INTERVAL_MS = 90_000; // every 90 seconds

async function uploadSnapshot(blob: Blob, token: string): Promise<string | null> {
  try {
    const formData = new FormData();
    formData.append("file", blob, `snapshot-${Date.now()}.jpg`);
    const res = await fetch(`${API_BASE}/uploads/local?purpose=proctoring_snapshot`, {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formData,
    });
    if (!res.ok) return null;
    const data = await res.json();
    return data?.url ?? data?.data?.url ?? null;
  } catch { return null; }
}

interface ProctorCameraProps {
  onSnapshot: (url: string, faceDetected: boolean) => void;
  onNoFace: () => void;
  token: string;
  // The live camera stream, for the proctor's live view.
  onStream?: (stream: MediaStream | null) => void;
}

export function ProctorCamera({ onSnapshot, onNoFace, token, onStream }: ProctorCameraProps) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const faceApiRef = useRef<any>(null);
  const [camActive, setCamActive] = useState(false);
  const [camError, setCamError] = useState("");
  const [faceStatus, setFaceStatus] = useState<"ok" | "missing" | "multiple" | "unknown">("unknown");

  async function loadFaceApi() {
    try {
      const faceapi = await import("face-api.js");
      const MODEL_URL = "/models";
      await Promise.all([
        faceapi.nets.tinyFaceDetector.loadFromUri(MODEL_URL),
        faceapi.nets.faceLandmark68TinyNet.loadFromUri(MODEL_URL),
      ]);
      faceApiRef.current = faceapi;
    } catch {
      // face-api.js models not present — continue without face detection
    }
  }

  async function detectFace(): Promise<{ count: number; lookingAway: boolean }> {
    if (!faceApiRef.current || !videoRef.current) return { count: 0, lookingAway: false };
    try {
      const faceapi = faceApiRef.current;
      const detections = await faceapi
        .detectAllFaces(videoRef.current, new faceapi.TinyFaceDetectorOptions({ inputSize: 224, scoreThreshold: 0.5 }))
        .withFaceLandmarks(true);
      if (detections.length === 0) return { count: 0, lookingAway: false };
      const lm = detections[0].landmarks;
      const noseTip = lm.getNose()[3];
      const leftEye = lm.getLeftEye();
      const rightEye = lm.getRightEye();
      const faceCenter = { x: (leftEye[0].x + rightEye[3].x) / 2, y: (leftEye[0].y + rightEye[3].y) / 2 };
      const xDeviation = Math.abs(noseTip.x - faceCenter.x);
      return { count: detections.length, lookingAway: xDeviation > 40 };
    } catch { return { count: 0, lookingAway: false }; }
  }

  async function takeSnapshot() {
    if (!videoRef.current || !canvasRef.current) return;
    const video = videoRef.current;
    const canvas = canvasRef.current;
    canvas.width = video.videoWidth || 320;
    canvas.height = video.videoHeight || 240;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    ctx.drawImage(video, 0, 0);

    const { count, lookingAway } = await detectFace();
    let faceDetected = count === 1 && !lookingAway;
    let newStatus: typeof faceStatus = "ok";

    if (count === 0) { newStatus = "missing"; faceDetected = false; onNoFace(); }
    else if (count > 1) { newStatus = "multiple"; faceDetected = false; }
    else if (lookingAway) { newStatus = "missing"; faceDetected = false; }
    else { newStatus = "ok"; }

    setFaceStatus(faceApiRef.current ? newStatus : "unknown");

    canvas.toBlob(async (blob) => {
      if (!blob) return;
      const url = await uploadSnapshot(blob, token);
      if (url) onSnapshot(url, faceDetected);
    }, "image/jpeg", 0.6);
  }

  useEffect(() => {
    loadFaceApi();
    navigator.mediaDevices.getUserMedia({ video: true, audio: false })
      .then((stream) => {
        streamRef.current = stream;
        if (videoRef.current) videoRef.current.srcObject = stream;
        setCamActive(true);
        onStream?.(stream);
      })
      .catch(() => setCamError("Camera access denied"));

    return () => { onStream?.(null); streamRef.current?.getTracks().forEach((t) => t.stop()); };
  }, []);

  useEffect(() => {
    if (!camActive) return;
    const id = setInterval(takeSnapshot, SNAPSHOT_INTERVAL_MS);
    return () => clearInterval(id);
  }, [camActive]);

  const STATUS_COLOR = { ok: "bg-emerald-500", missing: "bg-red-500", multiple: "bg-amber-500", unknown: "bg-slate-500" };
  const STATUS_LABEL = { ok: "Face OK", missing: "Face not detected", multiple: "Multiple faces", unknown: "Monitoring" };

  return (
    <div className="relative rounded-xl overflow-hidden bg-slate-900 border border-slate-700">
      <video ref={videoRef} autoPlay muted playsInline className="w-full h-36 object-cover" />
      <canvas ref={canvasRef} className="hidden" />
      {camError && (
        <div className="absolute inset-0 flex items-center justify-center bg-slate-900">
          <div className="text-center">
            <CameraOff size={20} className="text-red-400 mx-auto mb-1" />
            <p className="text-xs text-red-400">{camError}</p>
          </div>
        </div>
      )}
      <div className="absolute bottom-2 left-2 flex items-center gap-1.5">
        <div className={cn("w-2 h-2 rounded-full", STATUS_COLOR[faceStatus])} />
        <span className="text-[10px] text-white/80">{STATUS_LABEL[faceStatus]}</span>
      </div>
    </div>
  );
}
