import { useEffect, useRef, useState, type FocusEvent } from "react";

import { designSystemStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

const DURATION_MS = 5000;
/** Longer window so an action such as 「元に戻す」 stays reachable. */
const ACTION_DURATION_MS = 8000;
/** How long a moved focus target may take to render after the action, about a second. */
const FOCUS_RETRY_FRAMES = 60;

/** Bottom-right toast surface shared by pages that report saved actions. */
export const snackbarClassName =
  "fixed right-[var(--layout-page-padding)] bottom-[calc(var(--layout-mobile-navigation-clearance)+var(--space-4))] z-40 max-w-[min(calc(var(--layout-width-form)/2),calc(100vw-(var(--layout-page-padding)*2)))] rounded-[var(--radius-card)] border-l-[length:var(--space-content-tight)] border-l-accent bg-surface-1 px-[var(--space-4)] py-[var(--space-3)] font-bold shadow-[var(--shadow-raised)] empty:hidden md:bottom-[var(--space-6)]";

export type SnackbarNotice = Readonly<{
  /** Changes on every notice so repeated text is announced again. */
  id: number;
  text: string;
  tone: "status" | "error";
  action?: Readonly<{
    label: string;
    onAction(): void;
    /** Where the keyboard focus belongs once the action ran, such as a restored card. */
    focusAfter?(): HTMLElement | null;
  }>;
}>;

function isEditable(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || /^(?:INPUT|TEXTAREA|SELECT)$/u.test(target.tagName))
  );
}

function focusLost() {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

/**
 * One polite live region that replaces its notice in place instead of reflowing the page.
 * Status notices dismiss themselves; the timer pauses while the pointer or focus is inside.
 * An action also answers Ctrl+Z (⌘Z), so a keyboard user can undo without tabbing to the
 * corner, and the focus never drops to the page when the action replaces its own button.
 */
export function Snackbar({
  notice,
  onDismiss,
  className,
}: Readonly<{
  notice: SnackbarNotice | undefined;
  onDismiss(id: number): void;
  className?: string;
}>) {
  const [held, setHeld] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const action = notice?.action;
  const runActionRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    if (notice === undefined || notice.tone === "error" || held) return;
    const timer = window.setTimeout(
      () => onDismiss(notice.id),
      notice.action === undefined ? DURATION_MS : ACTION_DURATION_MS,
    );
    return () => window.clearTimeout(timer);
  }, [held, notice, onDismiss]);

  useEffect(() => {
    if (action === undefined) return;
    let frame = 0;
    const settleFocus = (startedInside: boolean) => {
      let attempts = 0;
      const step = () => {
        const target =
          action.focusAfter?.() ??
          (startedInside && returnFocusRef.current?.isConnected ? returnFocusRef.current : null);
        if (target !== null && (startedInside || focusLost() || action.focusAfter !== undefined)) {
          target.focus();
          return;
        }
        attempts += 1;
        if (attempts < FOCUS_RETRY_FRAMES) {
          frame = window.requestAnimationFrame(step);
        } else if (focusLost() && returnFocusRef.current?.isConnected) {
          returnFocusRef.current.focus();
        }
      };
      frame = window.requestAnimationFrame(step);
    };
    const run = () => {
      const startedInside = rootRef.current?.contains(document.activeElement) ?? false;
      action.onAction();
      settleFocus(startedInside);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.defaultPrevented ||
        !(event.ctrlKey || event.metaKey) ||
        event.altKey ||
        event.shiftKey ||
        event.key.toLowerCase() !== "z" ||
        isEditable(event.target)
      ) {
        return;
      }
      event.preventDefault();
      run();
    };
    runActionRef.current = run;
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      window.cancelAnimationFrame(frame);
      if (runActionRef.current === run) runActionRef.current = null;
    };
  }, [action]);

  const hold = (event: FocusEvent<HTMLDivElement>) => {
    setHeld(true);
    if (
      event.relatedTarget instanceof HTMLElement &&
      !event.currentTarget.contains(event.relatedTarget)
    ) {
      returnFocusRef.current = event.relatedTarget;
    }
  };

  const release = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setHeld(false);
  };

  const mac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/u.test(navigator.userAgent);

  return (
    <div
      aria-atomic="true"
      className={cn(
        snackbarClassName,
        // An action shares the line with its sentence instead of wrapping it.
        notice?.action !== undefined &&
          "max-w-[min(var(--layout-width-form),calc(100vw-(var(--layout-page-padding)*2)))]",
        notice?.tone === "error" && "border-l-warn",
        className,
      )}
      data-slot="snackbar"
      onBlur={release}
      onFocus={hold}
      onPointerEnter={() => setHeld(true)}
      onPointerLeave={() => setHeld(false)}
      ref={rootRef}
      role="status"
    >
      {notice === undefined ? null : (
        <span className="flex items-center gap-x-[var(--space-4)]" key={notice.id}>
          <span>{notice.text}</span>
          {notice.action === undefined ? null : (
            <button
              aria-keyshortcuts="Control+Z Meta+Z"
              className="-my-[var(--space-2)] inline-flex min-h-[var(--control-min-size)] shrink-0 items-center gap-[var(--space-2)] rounded-[var(--radius-control)] px-[var(--space-2)] text-accent-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring"
              onClick={() => runActionRef.current?.()}
              type="button"
            >
              {notice.action.label}
              {/* `aria-keyshortcuts` announces the shortcut; the hint is for sighted keyboard users. */}
              <kbd
                aria-hidden="true"
                className="hidden font-sans text-[length:var(--text-caption-size)] font-normal text-text-muted [@media(hover:hover)_and_(pointer:fine)]:inline"
              >
                {designSystemStrings.snackbarShortcut(mac)}
              </kbd>
            </button>
          )}
        </span>
      )}
    </div>
  );
}
