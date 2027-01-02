"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown } from "lucide-react";

const COLLAPSED = 420;

// Long text, cut to its first part with a button for the rest. The full text
// is always in the page, so search engines and "find in page" see it. Text
// that is only a little longer than the cut is shown whole.
export default function ReadMore({ children, more, less }: { children: ReactNode; more: string; less: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const [needed, setNeeded] = useState(true);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setNeeded(el.scrollHeight > COLLAPSED + 120);
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const cut = needed && !open;
  function toggle() {
    // Closing from far down the text would leave the reader somewhere else.
    if (open) ref.current?.parentElement?.scrollIntoView({ block: "center" });
    setOpen(!open);
  }

  return (
    <div>
      <div
        ref={ref}
        className={`relative ${cut ? "overflow-hidden" : ""}`}
        style={cut ? { maxHeight: COLLAPSED, maskImage: "linear-gradient(#000 70%, transparent)", WebkitMaskImage: "linear-gradient(#000 70%, transparent)" } : undefined}
      >
        {children}
      </div>
      {needed && (
        <button
          type="button"
          onClick={toggle}
          aria-expanded={open}
          className="mt-3 inline-flex min-h-[44px] items-center gap-1.5 text-base font-semibold text-teal-700 hover:text-teal-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-700"
        >
          {open ? less : more}
          <ChevronDown size={18} aria-hidden="true" className={open ? "rotate-180" : ""} />
        </button>
      )}
    </div>
  );
}
