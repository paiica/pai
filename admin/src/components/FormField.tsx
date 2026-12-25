import { isValidElement, type ReactNode } from "react";
import { Field } from "@paii/ui";

const NATIVE_CONTROLS = new Set(["input", "select", "textarea"]);
const LABEL_CLASS = "block text-xs font-semibold text-slate-700 mb-1.5";
const HINT_CLASS = "text-[10px] text-slate-400 mb-1.5";

// The admin's standard label + optional hint + control block. When the
// control is a plain <input>/<select>/<textarea> the label is linked to it
// (htmlFor/id, hint via aria-describedby) through @paii/ui's Field, so
// clicking the label focuses the control and screen readers announce it.
// Custom controls (pickers, uploaders) keep a plain, unlinked label.
export function FormField({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  if (isValidElement(children) && typeof children.type === "string" && NATIVE_CONTROLS.has(children.type)) {
    return (
      <Field label={label} hint={hint} labelClassName={LABEL_CLASS} hintClassName={HINT_CLASS}>
        {children}
      </Field>
    );
  }
  return (
    <div>
      <label className={LABEL_CLASS}>{label}</label>
      {hint && <p className={HINT_CLASS}>{hint}</p>}
      {children}
    </div>
  );
}
