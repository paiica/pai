// Local copy of packages/ui/src/confirm.tsx (@paii/ui). This site is built on Vercel
// from the lms-platform workspace, whose install can't see packages at the repo
// root, so it keeps its own copy. Keep the two in sync.
"use client";

import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from "react";
import { Dialog, DialogDescription, DialogTitle } from "./dialog";

export type ConfirmOptions = {
  /** Heading. Defaults to the provider's `labels.title` ("Are you sure?"). */
  title?: ReactNode;
  /** The question itself, e.g. the text you used to pass to confirm(). */
  description?: ReactNode;
  /** Text of the confirm button. Default "Confirm". */
  confirmLabel?: ReactNode;
  /** Text of the cancel button. Default "Cancel". */
  cancelLabel?: ReactNode;
  /** Style the confirm button as destructive and focus Cancel first. */
  danger?: boolean;
};

/** A plain string is shorthand for `{ description: string }`. */
export type ConfirmRequest = ConfirmOptions | string;
export type ConfirmFn = (request: ConfirmRequest) => Promise<boolean>;

export type ConfirmClassNames = {
  overlay?: string;
  panel?: string;
  body?: string;
  title?: string;
  description?: string;
  actions?: string;
  cancel?: string;
  confirm?: string;
  confirmDanger?: string;
};

export type ConfirmLabels = { title?: ReactNode; confirm?: ReactNode; cancel?: ReactNode };

const DEFAULT_CLASSES: Required<ConfirmClassNames> = {
  overlay: "fixed inset-0 z-[70] flex items-center justify-center bg-black/40 p-4",
  panel: "w-full max-w-sm rounded-2xl bg-white p-6 shadow-xl outline-none",
  body: "mb-5",
  title: "text-lg font-bold text-slate-900",
  description: "mt-1 text-sm text-slate-600",
  actions: "flex gap-3",
  cancel:
    "flex-1 rounded-lg border border-slate-300 px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500",
  confirm:
    "flex-1 rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white hover:bg-slate-800 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-500",
  confirmDanger:
    "flex-1 rounded-lg bg-red-600 px-4 py-2 text-sm font-semibold text-white hover:bg-red-700 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-red-600",
};

export interface ConfirmDialogProps extends ConfirmOptions {
  open: boolean;
  onConfirm: () => void;
  onCancel: () => void;
  /** Override any part of the default styling. */
  classNames?: ConfirmClassNames;
  /** Default texts, e.g. translated ones. */
  labels?: ConfirmLabels;
  /** Optional icon shown beside the text, e.g. a warning triangle. */
  icon?: ReactNode | ((danger: boolean) => ReactNode);
}

/**
 * A yes/no confirmation in an accessible alert dialog. Escape and a click on
 * the backdrop cancel; Cancel gets focus first for destructive actions.
 */
export function ConfirmDialog({
  open,
  onConfirm,
  onCancel,
  title,
  description,
  confirmLabel,
  cancelLabel,
  danger = false,
  classNames,
  labels,
  icon,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const confirmRef = useRef<HTMLButtonElement>(null);
  const c = { ...DEFAULT_CLASSES, ...classNames };
  const iconNode = typeof icon === "function" ? icon(danger) : icon;
  const text = (
    <div>
      <DialogTitle className={c.title}>{title ?? labels?.title ?? "Are you sure?"}</DialogTitle>
      {description != null && description !== "" && (
        <DialogDescription className={c.description}>{description}</DialogDescription>
      )}
    </div>
  );
  return (
    <Dialog
      open={open}
      onClose={onCancel}
      role="alertdialog"
      initialFocusRef={danger ? cancelRef : confirmRef}
      overlayClassName={c.overlay}
      className={c.panel}
    >
      <div className={c.body}>
        {iconNode ? (
          <div className="flex items-start gap-3">
            {iconNode}
            {text}
          </div>
        ) : (
          text
        )}
      </div>
      <div className={c.actions}>
        <button ref={cancelRef} type="button" onClick={onCancel} className={c.cancel}>
          {cancelLabel ?? labels?.cancel ?? "Cancel"}
        </button>
        <button
          ref={confirmRef}
          type="button"
          onClick={onConfirm}
          className={danger ? c.confirmDanger : c.confirm}
        >
          {confirmLabel ?? labels?.confirm ?? "Confirm"}
        </button>
      </div>
    </Dialog>
  );
}

function toOptions(request: ConfirmRequest): ConfirmOptions {
  return typeof request === "string" ? { description: request } : request;
}

function textOf(node: ReactNode): string {
  return typeof node === "string" || typeof node === "number" ? String(node) : "";
}

// Outside a provider, fall back to the browser's own confirm() so a page
// never silently skips its check.
const ConfirmContext = createContext<ConfirmFn>(async (request) => {
  if (typeof window === "undefined") return false;
  const o = toOptions(request);
  return window.confirm(textOf(o.description) || textOf(o.title) || "Are you sure?");
});

/**
 * Returns `confirm(options)`, an awaitable replacement for window.confirm():
 *
 *   const confirm = useConfirm();
 *   if (!(await confirm({ description: "Delete this?", danger: true }))) return;
 */
export function useConfirm(): ConfirmFn {
  return useContext(ConfirmContext);
}

type Pending = ConfirmOptions & { resolve: (ok: boolean) => void };

export interface ConfirmDialogProviderProps {
  children: ReactNode;
  classNames?: ConfirmClassNames;
  labels?: ConfirmLabels;
  icon?: ConfirmDialogProps["icon"];
}

/** Put once near the root of a layout; every useConfirm() below shares it. */
export function ConfirmDialogProvider({ children, classNames, labels, icon }: ConfirmDialogProviderProps) {
  const [pending, setPending] = useState<Pending | null>(null);

  const confirm = useCallback<ConfirmFn>((request) => {
    return new Promise<boolean>((resolve) => {
      setPending((prev) => {
        // A second request while one is open cancels the first.
        prev?.resolve(false);
        return { ...toOptions(request), resolve };
      });
    });
  }, []);

  const settle = useCallback((result: boolean) => {
    setPending((prev) => {
      prev?.resolve(result);
      return null;
    });
  }, []);

  return (
    <ConfirmContext.Provider value={confirm}>
      {children}
      <ConfirmDialog
        open={pending !== null}
        title={pending?.title}
        description={pending?.description}
        confirmLabel={pending?.confirmLabel}
        cancelLabel={pending?.cancelLabel}
        danger={pending?.danger}
        onConfirm={() => settle(true)}
        onCancel={() => settle(false)}
        classNames={classNames}
        labels={labels}
        icon={icon}
      />
    </ConfirmContext.Provider>
  );
}
