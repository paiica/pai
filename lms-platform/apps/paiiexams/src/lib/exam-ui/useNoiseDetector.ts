"use client";

import { useEffect, useRef, useState } from "react";

const AUDIO_CHECK_INTERVAL_MS = 5_000;
const NOISE_THRESHOLD = 0.15; // 0-1 RMS level

export function useNoiseDetector(onNoise: () => void) {
  const [micActive, setMicActive] = useState(false);
  const [level, setLevel] = useState(0);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const noiseCountRef = useRef(0);

  useEffect(() => {
    navigator.mediaDevices.getUserMedia({ audio: true, video: false })
      .then((stream) => {
        streamRef.current = stream;
        const ctx = new AudioContext();
        const src = ctx.createMediaStreamSource(stream);
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        src.connect(analyser);
        analyserRef.current = analyser;
        setMicActive(true);
      })
      .catch(() => { /* mic denied — skip noise detection */ });

    return () => { streamRef.current?.getTracks().forEach((t) => t.stop()); };
  }, []);

  useEffect(() => {
    if (!micActive) return;
    const id = setInterval(() => {
      const analyser = analyserRef.current;
      if (!analyser) return;
      const buf = new Uint8Array(analyser.fftSize);
      analyser.getByteTimeDomainData(buf);
      let sum = 0;
      for (const v of buf) sum += (v / 128 - 1) ** 2;
      const rms = Math.sqrt(sum / buf.length);
      setLevel(rms);
      if (rms > NOISE_THRESHOLD) {
        noiseCountRef.current++;
        if (noiseCountRef.current >= 3) {
          onNoise();
          noiseCountRef.current = 0;
        }
      } else {
        noiseCountRef.current = 0;
      }
    }, AUDIO_CHECK_INTERVAL_MS);
    return () => clearInterval(id);
  }, [micActive, onNoise]);

  return { micActive, level };
}
