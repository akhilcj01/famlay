"use client";

import { XIcon } from "@phosphor-icons/react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { DUR, EASE_IN, EASE_OUT, SPRING_SHEET } from "@/lib/motion";

/**
 * Bottom sheet on phones, right-hand drawer from 768px. Escape and the scrim close it; focus
 * moves into the sheet on open and back to the trigger on close. Reduced motion: fade only.
 */
/** True from 768px up (the slip and sheets switch to rails/drawers there). */
export function useIsDesktop(query = "(min-width: 768px)") {
  const [match, setMatch] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => setMatch(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [query]);
  return match;
}

export function Sheet({
  open,
  onClose,
  title,
  children,
  footer,
  variant = "drawer",
}: {
  open: boolean;
  onClose: () => void;
  title: string;
  children: ReactNode;
  footer?: ReactNode;
  /** desktop: "drawer" slides in from the right; "dialog" is a centered 400px dialog over the dimmed page (invite sign-up, §4.12) */
  variant?: "drawer" | "dialog";
}) {
  const reduce = useReducedMotion();
  const desktop = useIsDesktop();
  const dialog = variant === "dialog";
  const off = desktop ? (dialog ? { opacity: 0, scale: 0.97 } : { x: "100%" }) : { y: "100%" };
  const on = desktop ? (dialog ? { opacity: 1, scale: 1 } : { x: 0 }) : { y: 0 };
  const id = useId();
  const panel = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(null);

  useEffect(() => {
    if (!open) return;
    opener.current = document.activeElement;
    const t = setTimeout(() => {
      const el =
        panel.current?.querySelector<HTMLElement>("[data-autofocus]") ??
        panel.current?.querySelector<HTMLElement>("input:not([type=hidden]), textarea, button:not([data-close])");
      (el ?? panel.current)?.focus();
    }, 30);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("keydown", onKey);
      if (opener.current instanceof HTMLElement) opener.current.focus();
    };
  }, [open, onClose]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-[70]">
          <motion.div
            className="absolute inset-0 bg-black/60"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: DUR[3], ease: EASE_OUT }}
            onClick={onClose}
            aria-hidden
          />
          <motion.div
            ref={panel}
            role="dialog"
            aria-modal="true"
            aria-labelledby={id}
            tabIndex={-1}
            className={
              dialog
                ? "raised absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[14px] border-t border-line bg-glass-2 backdrop-blur-xl outline-none md:inset-x-auto md:bottom-auto md:left-1/2 md:top-1/2 md:max-h-[85dvh] md:w-[400px] md:-translate-x-1/2 md:-translate-y-1/2 md:rounded-[14px] md:border"
                : "raised absolute inset-x-0 bottom-0 flex max-h-[88dvh] flex-col rounded-t-[14px] border-t border-line bg-glass-2 backdrop-blur-xl outline-none md:inset-y-0 md:left-auto md:right-0 md:max-h-none md:w-[420px] md:rounded-none md:border-l md:border-t-0"
            }
            initial={reduce ? { opacity: 0 } : off}
            animate={reduce ? { opacity: 1 } : on}
            exit={reduce ? { opacity: 0 } : { ...off, transition: { duration: DUR[3], ease: EASE_IN } }}
            transition={reduce ? { duration: DUR[3] } : SPRING_SHEET}
          >
            <div className="mx-auto mt-2 h-1 w-9 rounded-full bg-line-strong md:hidden" aria-hidden />
            <div className="flex items-center justify-between gap-3 px-4 pb-2 pt-3 md:pt-5">
              <h2 id={id} className="text-[17px] leading-6 tracking-[-0.01em] text-ink">
                {title}
              </h2>
              <button type="button" data-close onClick={onClose} className="press -mr-2 grid h-11 w-11 place-items-center rounded-full text-ink-2 hover:bg-surface-3 hover:text-ink" aria-label="Close">
                <XIcon size={20} />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-4">{children}</div>
            {footer && <div className="border-t border-line px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3">{footer}</div>}
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
