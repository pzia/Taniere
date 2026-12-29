import { useEffect, useRef } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { trappedFocusIndex } from "../shared/ux";

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function focusableElements(dialog: HTMLElement): HTMLElement[] {
  return Array.from(dialog.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (element) => element.getAttribute("aria-hidden") !== "true",
  );
}

interface ModalProps {
  labelledBy: string;
  onClose: () => void;
  children: ReactNode;
  className?: string;
  restoreFocus?: () => void;
}

export function restoreModalFocus(
  trigger: HTMLElement | null,
  fallback?: () => void,
): void {
  if (trigger?.isConnected && trigger.tabIndex >= 0) trigger.focus();
  else fallback?.();
}

export function Modal({
  labelledBy,
  onClose,
  children,
  className = "",
  restoreFocus,
}: ModalProps) {
  const dialogRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef(onClose);
  const restoreFocusRef = useRef(restoreFocus);
  closeRef.current = onClose;
  restoreFocusRef.current = restoreFocus;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const trigger =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const scrollY = window.scrollY;
    const body = document.body;
    const previous = {
      position: body.style.position,
      top: body.style.top,
      width: body.style.width,
      overflow: body.style.overflow,
    };
    body.style.position = "fixed";
    body.style.top = `-${scrollY}px`;
    body.style.width = "100%";
    body.style.overflow = "hidden";
    const frame = window.requestAnimationFrame(() => {
      const first = focusableElements(dialog)[0];
      (first ?? dialog).focus();
    });
    return () => {
      window.cancelAnimationFrame(frame);
      body.style.position = previous.position;
      body.style.top = previous.top;
      body.style.width = previous.width;
      body.style.overflow = previous.overflow;
      window.scrollTo(0, scrollY);
      restoreModalFocus(trigger, restoreFocusRef.current);
    };
  }, []);

  const keyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      closeRef.current();
      return;
    }
    const elements = focusableElements(event.currentTarget);
    const active =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const activeIndex = active ? elements.indexOf(active) : -1;
    const next = trappedFocusIndex(
      event.key,
      activeIndex,
      elements.length,
      event.shiftKey,
    );
    if (next === null) return;
    event.preventDefault();
    (elements[next] ?? event.currentTarget).focus();
  };

  const backdrop = (event: MouseEvent<HTMLDivElement>) => {
    if (event.target === event.currentTarget) onClose();
  };

  return (
    <div className="modal-backdrop" role="presentation" onMouseDown={backdrop}>
      <section
        ref={dialogRef}
        className={`modal ${className}`.trim()}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onKeyDown={keyDown}
      >
        {children}
      </section>
    </div>
  );
}
