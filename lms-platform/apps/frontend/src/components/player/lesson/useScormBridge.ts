"use client";

import { useEffect } from "react";
import { api } from "@/lib/api";

/**
 * SCORM packages carry a bridge script (injected at import time) that
 * implements window.API in-memory and reports out via postMessage, since
 * the SCO is hosted cross-origin on R2 and can't read window.parent.API
 * directly. Only messages from this exact iframe's contentWindow are
 * trusted for progress — anything else on the page could otherwise spoof it.
 *
 * Also relays text selected inside the frame to the AI Professor's
 * "ask about this" popup. `progressUrl` is the route's own
 * .../scorm-progress endpoint; pass null to install nothing.
 */
export function useScormBridge(
  iframeRef: React.RefObject<HTMLIFrameElement | null>,
  progressUrl: string | null,
  token: string | null | undefined,
  onComplete: () => void,
) {
  useEffect(() => {
    if (!progressUrl || !token) return;
    function onScormMessage(event: MessageEvent) {
      // Text-selection relays are trusted more loosely than progress events
      // below: a sandboxed srcDoc iframe (no allow-same-origin) can have an
      // opaque-origin contentWindow reference that doesn't always compare
      // === equal to what the parent captured earlier in some browsers, and
      // showing a popup with the wrong text is low-stakes compared to
      // trusting a fake progress/grade report.
      if (event.data?.type === "scorm-text-selected") {
        const frame = iframeRef.current;
        if (!frame) return;
        const text: string = event.data.text ?? "";
        if (!text) {
          window.dispatchEvent(new CustomEvent("paii:lesson-frame-selection", { detail: null }));
          return;
        }
        const frameRect = frame.getBoundingClientRect();
        const r = event.data.rect ?? { left: 0, top: 0, width: 0, height: 0 };
        window.dispatchEvent(new CustomEvent("paii:lesson-frame-selection", {
          detail: { text, x: frameRect.left + r.left + r.width / 2, y: frameRect.top + r.top },
        }));
        return;
      }

      if (event.source !== iframeRef.current?.contentWindow) return;

      if (event.data?.type === "scorm-event") {
        const cmi = event.data.cmi ?? {};
        const status = cmi["cmi.core.lesson_status"];
        const completed = status === "completed" || status === "passed";
        const rawScore = cmi["cmi.core.score.raw"];
        const score = rawScore !== undefined && rawScore !== "" && !Number.isNaN(Number(rawScore))
          ? Number(rawScore)
          : undefined;
        api.post<any>(progressUrl!, { completed, score, cmi_snapshot: cmi }, token!)
          .then(() => { if (completed) onComplete(); })
          .catch(() => {});
      }
    }
    window.addEventListener("message", onScormMessage);
    return () => window.removeEventListener("message", onScormMessage);
    // onComplete is intentionally not a dependency (same as before the
    // player merge): it's the page's SWR mutate, which is stable.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [progressUrl, token]);
}
