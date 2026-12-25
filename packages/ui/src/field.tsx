import { cloneElement, isValidElement, useId, type ReactElement, type ReactNode } from "react";

/** Props Field hands to its control so the label, hint and error are linked to it. */
export type FieldControlProps = {
  id: string;
  "aria-describedby"?: string;
  "aria-invalid"?: true;
};

export interface FieldProps {
  /** Visible label text. */
  label: ReactNode;
  /**
   * The control: a single <input>, <select>, <textarea> (or a component that
   * passes `id` and aria-* props on to one), or a function receiving those props.
   */
  children: ReactElement | ((control: FieldControlProps) => ReactNode);
  /** Help text shown under the label. */
  hint?: ReactNode;
  /** Error text; also marks the control aria-invalid. */
  error?: ReactNode;
  /** Use your own id instead of a generated one. */
  id?: string;
  /** Adds a visual "*" after the label (set `required` on the control yourself). */
  required?: boolean;
  className?: string;
  labelClassName?: string;
  hintClassName?: string;
  errorClassName?: string;
}

function joinIds(...ids: Array<string | undefined | false>): string | undefined {
  const s = ids.filter(Boolean).join(" ");
  return s || undefined;
}

/**
 * A label linked to its control (htmlFor/id), with optional hint and error
 * text announced via aria-describedby. Works in server and client components.
 */
export function Field({
  label,
  children,
  hint,
  error,
  id,
  required,
  className,
  labelClassName = "mb-1.5 block text-sm font-medium text-slate-700",
  hintClassName = "mb-1.5 text-xs text-slate-500",
  errorClassName = "mt-1 text-xs text-red-600",
}: FieldProps) {
  const generated = useId();
  const controlId = id ?? `${generated}-control`;
  const hintId = hint ? `${controlId}-hint` : undefined;
  const errorId = error ? `${controlId}-error` : undefined;

  let control: ReactNode;
  if (typeof children === "function") {
    control = children({
      id: controlId,
      "aria-describedby": joinIds(hintId, errorId),
      ...(error ? { "aria-invalid": true as const } : {}),
    });
  } else if (isValidElement<Record<string, unknown>>(children)) {
    const own = children.props;
    control = cloneElement(children, {
      id: (own.id as string | undefined) ?? controlId,
      "aria-describedby": joinIds(own["aria-describedby"] as string | undefined, hintId, errorId),
      ...(error ? { "aria-invalid": true } : {}),
    });
  } else {
    control = children;
  }
  // If the child brought its own id, point the label at that.
  const labelFor =
    typeof children !== "function" && isValidElement<Record<string, unknown>>(children)
      ? ((children.props.id as string | undefined) ?? controlId)
      : controlId;

  return (
    <div className={className}>
      <label htmlFor={labelFor} className={labelClassName}>
        {label}
        {required && (
          <span aria-hidden="true" className="ml-0.5 text-red-600">
            *
          </span>
        )}
      </label>
      {hint && (
        <p id={hintId} className={hintClassName}>
          {hint}
        </p>
      )}
      {control}
      {error && (
        <p id={errorId} className={errorClassName} role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
