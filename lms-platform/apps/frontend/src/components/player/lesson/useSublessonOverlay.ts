"use client";

import { useEffect, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import useSWR from "swr";

/**
 * Sublesson overlay state for a lesson page. "Copy Sublesson link" in the
 * admin builder produces a ?sublesson=<id> deep link, which this opens on
 * load; savedScrollY makes "Back to Lesson" return the student to exactly
 * where they were instead of the top of the page.
 *
 * `sublessonsUrl` is the route's own endpoint prefix, e.g.
 * /learn/:enrollmentId/lesson/:lessonId/sublessons — or null until known.
 */
export function useSublessonOverlay(
  sublessonsUrl: string | null,
  token: string | null | undefined,
  fetcher: (url: string, token: string) => Promise<any>,
) {
  const searchParams = useSearchParams();
  const [openSublessonId, setOpenSublessonId] = useState<string | null>(null);
  const savedScrollY = useRef(0);

  useEffect(() => {
    const fromUrl = searchParams.get("sublesson");
    if (fromUrl) setOpenSublessonId(fromUrl);
    // Only ever auto-open once per page load — not on every searchParams
    // identity change, or closing the overlay would immediately reopen it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data: sublessonResp, isLoading, error } = useSWR(
    token && sublessonsUrl && openSublessonId
      ? [`${sublessonsUrl}/${openSublessonId}`, token]
      : null,
    ([url, t]) => fetcher(url, t)
  );

  function openSublesson(id: string) {
    savedScrollY.current = window.scrollY;
    setOpenSublessonId(id);
  }

  function closeSublesson() {
    setOpenSublessonId(null);
    const url = new URL(window.location.href);
    url.searchParams.delete("sublesson");
    window.history.replaceState({}, "", url.toString());
    requestAnimationFrame(() => window.scrollTo({ top: savedScrollY.current }));
  }

  return {
    openSublesson,
    overlayProps: {
      open: !!openSublessonId,
      sublesson: openSublessonId ? sublessonResp?.sublesson ?? null : null,
      loading: !!openSublessonId && isLoading,
      error: openSublessonId ? error : null,
      onClose: closeSublesson,
    },
  };
}
