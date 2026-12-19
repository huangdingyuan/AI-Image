"use client";

import { X } from "lucide-react";
import { useEffect, useRef, type ReactNode } from "react";

type AdminDialogProps = {
  titleId: string;
  descriptionId?: string;
  onClose: () => void;
  closeLabel: string;
  pending?: boolean;
  children: ReactNode;
  maxWidthClassName?: string;
};

export function AdminDialog({
  titleId,
  descriptionId,
  onClose,
  closeLabel,
  pending = false,
  children,
  maxWidthClassName = "max-w-lg",
}: AdminDialogProps) {
  const panelRef = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  const pendingRef = useRef(pending);

  useEffect(() => {
    closeRef.current = onClose;
    pendingRef.current = pending;
  }, [onClose, pending]);

  useEffect(() => {
    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const panel = panelRef.current;
    const target =
      panel?.querySelector<HTMLElement>("[data-autofocus]") ??
      panel?.querySelector<HTMLElement>(
        "button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href]",
      );
    target?.focus();

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape" && !pendingRef.current) {
        event.preventDefault();
        closeRef.current();
        return;
      }
      if (event.key !== "Tab" || !panel) return;
      const focusable = Array.from(
        panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
        ),
      ).filter((element) => !element.hasAttribute("hidden"));
      if (focusable.length === 0) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("keydown", handleKeyDown);
      previousFocus?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/35 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !pending) onClose();
      }}
    >
      <div
        ref={panelRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={descriptionId}
        className={`border-border bg-surface max-h-[calc(100dvh-2rem)] w-full overflow-y-auto rounded-lg border shadow-xl ${maxWidthClassName}`}
      >
        <div className="bg-surface sticky top-0 z-10 flex items-center justify-end border-b border-transparent px-3 pt-3">
          <button
            type="button"
            onClick={onClose}
            disabled={pending}
            aria-label={closeLabel}
            className="text-muted hover:bg-canvas hover:text-foreground inline-flex size-11 items-center justify-center rounded-md transition-colors disabled:opacity-50"
          >
            <X aria-hidden="true" size={18} />
          </button>
        </div>
        <div className="px-5 pb-5 sm:px-6 sm:pb-6">{children}</div>
      </div>
    </div>
  );
}
