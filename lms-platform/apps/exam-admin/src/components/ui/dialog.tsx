// Local copy of packages/ui/src/dialog.tsx (@paii/ui). This site is built on Vercel
// from the lms-platform workspace, whose install can't see packages at the repo
// root, so it keeps its own copy. Keep the two in sync.
"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type ReactNode,
  type RefObject,
} from "react";

// Elements a keyboard user can Tab to. Hidden or disabled ones are
// filtered out at run time in `getFocusable`.
const FOCUSABLE = [
  "a[href]",
  "area[href]",
  "button:not([disabled])",
  "input:not([disabled]):not([type='hidden'])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "iframe",
  "audio[controls]",
  "video[controls]",
  "[contenteditable]:not([contenteditable='false'])",
  "[tabindex]:not([tabindex='-1'])",
].join(",");

export function getFocusable(root: HTMLElement): HTMLElement[] {
  return Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => !el.hasAttribute("inert") && el.getClientRects().length > 0,
  );
}

// useLayoutEffect warns during server rendering; fall back to useEffect there.
const useIsomorphicLayoutEffect = typeof window === "undefined" ? useEffect : useLayoutEffect;

// Open dialogs, innermost last. Only the innermost one reacts to Escape and
// owns the Tab trap, so a confirm opened on top of a form modal behaves.
const openStack: string[] = [];

// Body scroll lock shared by every open dialog: the first one to open saves
// the page's overflow, the last one to close puts it back.
let lockCount = 0;
let savedOverflow = "";
function lockScroll() {
  if (typeof document === "undefined") return;
  if (lockCount === 0) {
    savedOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
  }
  lockCount += 1;
}
function unlockScroll() {
  if (typeof document === "undefined") return;
  lockCount = Math.max(0, lockCount - 1);
  if (lockCount === 0) document.body.style.overflow = savedOverflow;
}

type DialogContextValue = {
  titleId: string;
  descriptionId: string;
  setHasTitle: (v: boolean) => void;
  setHasDescription: (v: boolean) => void;
};
const DialogContext = createContext<DialogContextValue | null>(null);

export const DEFAULT_OVERLAY_CLASS =
  "fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4";
export const DEFAULT_PANEL_CLASS =
  "relative w-full max-w-md rounded-2xl bg-white p-6 shadow-xl outline-none";

export interface DialogProps extends Omit<HTMLAttributes<HTMLDivElement>, "title" | "role"> {
  /** Whether the dialog is shown. When false nothing is rendered. */
  open: boolean;
  /** Called on Escape, on an overlay click, and from your own close buttons. */
  onClose: () => void;
  /** "alertdialog" for confirmations that interrupt the user. */
  role?: "dialog" | "alertdialog";
  /** Close when Escape is pressed. Default true. */
  closeOnEscape?: boolean;
  /** Close when the dimmed backdrop is clicked. Default true. */
  closeOnOverlayClick?: boolean;
  /**
   * Element to focus when the dialog opens. Without it, the first element
   * marked `data-autofocus` (or `autoFocus`) gets focus, then the first
   * focusable element, then the dialog itself.
   */
  initialFocusRef?: RefObject<HTMLElement | null>;
  /** Classes for the full-screen backdrop. Replaces the default. */
  overlayClassName?: string;
  /** Classes for the dialog panel. Replaces the default. */
  className?: string;
  /** Lock page scroll while open. Default true. */
  lockScroll?: boolean;
  children: ReactNode;
}

/**
 * A modal dialog with the behaviour screen-reader and keyboard users expect:
 * role="dialog" + aria-modal, a name from <DialogTitle> (or aria-label),
 * focus moved inside on open and kept there with Tab, Escape to close, focus
 * returned to whatever opened it, and page scroll locked behind it.
 */
export function Dialog({ open, ...rest }: DialogProps) {
  if (!open) return null;
  return <DialogPanel {...rest} />;
}

function DialogPanel({
  onClose,
  role = "dialog",
  closeOnEscape = true,
  closeOnOverlayClick = true,
  initialFocusRef,
  overlayClassName,
  className,
  lockScroll: shouldLock = true,
  children,
  onKeyDown,
  "aria-label": ariaLabel,
  "aria-labelledby": ariaLabelledBy,
  "aria-describedby": ariaDescribedBy,
  ...rest
}: Omit<DialogProps, "open">) {
  const uid = useId();
  const titleId = `${uid}-title`;
  const descriptionId = `${uid}-description`;
  const [hasTitle, setHasTitle] = useState(false);
  const [hasDescription, setHasDescription] = useState(false);
  const panelRef = useRef<HTMLDivElement>(null);
  const pressedOnOverlay = useRef(false);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Register on the stack, lock scroll, move focus in, and give it back on close.
  useIsomorphicLayoutEffect(() => {
    const previouslyFocused =
      typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
    openStack.push(uid);
    if (shouldLock) lockScroll();

    const panel = panelRef.current;
    if (panel && !panel.contains(document.activeElement)) {
      const target =
        initialFocusRef?.current ??
        panel.querySelector<HTMLElement>("[data-autofocus],[autofocus]") ??
        getFocusable(panel)[0] ??
        panel;
      target.focus({ preventScroll: true });
    }

    return () => {
      const i = openStack.lastIndexOf(uid);
      if (i !== -1) openStack.splice(i, 1);
      if (shouldLock) unlockScroll();
      if (previouslyFocused && previouslyFocused.isConnected && typeof previouslyFocused.focus === "function") {
        // Let React finish removing the dialog before moving focus back.
        setTimeout(() => previouslyFocused.focus({ preventScroll: true }), 0);
      }
    };
    // Runs once per opening; the props it reads only matter at that moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Escape is listened for on the document so it works even if focus has
  // somehow left the panel (e.g. a click on a non-focusable area).
  useEffect(() => {
    if (!closeOnEscape) return;
    function onDocKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (openStack[openStack.length - 1] !== uid) return;
      e.preventDefault();
      onCloseRef.current();
    }
    document.addEventListener("keydown", onDocKeyDown);
    return () => document.removeEventListener("keydown", onDocKeyDown);
  }, [closeOnEscape, uid]);

  // Pull focus back in if it escapes (e.g. a click on the page behind in
  // browsers that allow it, or a programmatic focus elsewhere).
  useEffect(() => {
    function onFocusIn(e: FocusEvent) {
      if (openStack[openStack.length - 1] !== uid) return;
      const panel = panelRef.current;
      if (!panel || panel.contains(e.target as Node)) return;
      (getFocusable(panel)[0] ?? panel).focus({ preventScroll: true });
    }
    document.addEventListener("focusin", onFocusIn);
    return () => document.removeEventListener("focusin", onFocusIn);
  }, [uid]);

  const handleKeyDown = useCallback(
    (e: ReactKeyboardEvent<HTMLDivElement>) => {
      onKeyDown?.(e);
      if (e.defaultPrevented || e.key !== "Tab") return;
      const panel = panelRef.current;
      if (!panel) return;
      const items = getFocusable(panel);
      if (items.length === 0) {
        e.preventDefault();
        panel.focus();
        return;
      }
      const first = items[0];
      const last = items[items.length - 1];
      const active = document.activeElement;
      if (e.shiftKey && (active === first || active === panel)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && active === last) {
        e.preventDefault();
        first.focus();
      }
    },
    [onKeyDown],
  );

  // Only a press that starts *and* ends on the backdrop closes it, so
  // selecting text in an input and releasing outside doesn't.
  function onOverlayMouseDown(e: ReactMouseEvent<HTMLDivElement>) {
    pressedOnOverlay.current = e.target === e.currentTarget;
  }
  function onOverlayClick(e: ReactMouseEvent<HTMLDivElement>) {
    if (closeOnOverlayClick && pressedOnOverlay.current && e.target === e.currentTarget) {
      onCloseRef.current();
    }
    pressedOnOverlay.current = false;
  }

  const ctx = useMemo(
    () => ({ titleId, descriptionId, setHasTitle, setHasDescription }),
    [titleId, descriptionId],
  );
  return (
    <DialogContext.Provider value={ctx}>
      <div
        className={overlayClassName ?? DEFAULT_OVERLAY_CLASS}
        onMouseDown={onOverlayMouseDown}
        onClick={onOverlayClick}
      >
        <div
          ref={panelRef}
          role={role}
          aria-modal="true"
          aria-label={ariaLabel}
          aria-labelledby={ariaLabelledBy ?? (hasTitle && !ariaLabel ? titleId : undefined)}
          aria-describedby={ariaDescribedBy ?? (hasDescription ? descriptionId : undefined)}
          tabIndex={-1}
          {...rest}
          className={className ?? DEFAULT_PANEL_CLASS}
          onKeyDown={handleKeyDown}
        >
          {children}
        </div>
      </div>
    </DialogContext.Provider>
  );
}

type HeadingTag = "h1" | "h2" | "h3" | "h4" | "p" | "div";

export interface DialogTitleProps extends HTMLAttributes<HTMLHeadingElement> {
  /** Element to render. Default "h2". */
  as?: HeadingTag;
}

/** The dialog's visible name; wires itself to the dialog's aria-labelledby. */
export function DialogTitle({ as: Tag = "h2", ...props }: DialogTitleProps) {
  const ctx = useContext(DialogContext);
  useIsomorphicLayoutEffect(() => {
    ctx?.setHasTitle(true);
    return () => ctx?.setHasTitle(false);
  }, [ctx]);
  return <Tag id={ctx?.titleId} {...props} />;
}

export interface DialogDescriptionProps extends HTMLAttributes<HTMLElement> {
  /** Element to render. Default "p". */
  as?: "p" | "div";
}

/** Supporting text read out after the title; wires itself to aria-describedby. */
export function DialogDescription({ as: Tag = "p", ...props }: DialogDescriptionProps) {
  const ctx = useContext(DialogContext);
  useIsomorphicLayoutEffect(() => {
    ctx?.setHasDescription(true);
    return () => ctx?.setHasDescription(false);
  }, [ctx]);
  return <Tag id={ctx?.descriptionId} {...props} />;
}
