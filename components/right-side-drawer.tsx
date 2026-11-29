"use client";

import { useEffect, useRef, useState, useCallback, useId, type ReactNode } from "react";

export function focusableDrawerElements(container: HTMLElement): HTMLElement[] {
  return [...container.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, summary, [tabindex]',
  )].filter((element) => {
    if (element.tabIndex < 0 || element.matches(":disabled")) return false;
    for (let ancestor: HTMLElement | null = element; ancestor; ancestor = ancestor.parentElement) {
      if (ancestor.hidden || ancestor.hasAttribute("inert")) return false;
      const style = getComputedStyle(ancestor);
      if (style.display === "none" || style.visibility === "hidden" || style.visibility === "collapse") return false;
      // A closed disclosure exposes only its first summary and that summary's children.
      if (ancestor instanceof HTMLDetailsElement && !ancestor.open) {
        const summary = ancestor.querySelector(":scope > summary");
        if (!summary?.contains(element)) return false;
      }
    }
    return true;
  });
}

export function RightSideDrawer({
  variant,
  drawerId,
  titleId,
  title,
  kicker,
  dialogLabel,
  closeLabel,
  opener,
  onClose,
  headerAction,
  children,
}: {
  variant: "scenario-controls" | "lunch-money-mappings";
  drawerId: string;
  titleId: string;
  title: string;
  kicker: string;
  dialogLabel?: string;
  closeLabel: string;
  opener: HTMLButtonElement | null;
  onClose: () => void;
  headerAction?: ReactNode;
  children: ReactNode;
}) {
  const dialogRef = useRef<HTMLElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    const previousOverflow = window.document.body.style.overflow;
    window.document.body.style.overflow = "hidden";
    focusableDrawerElements(dialog)[0]?.focus();

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const elements = focusableDrawerElements(dialog!);
      if (elements.length === 0) {
        event.preventDefault();
        return;
      }
      const first = elements[0]!;
      const last = elements.at(-1)!;
      if (event.shiftKey && window.document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && window.document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    }

    window.document.addEventListener("keydown", onKeyDown);
    return () => {
      window.document.removeEventListener("keydown", onKeyDown);
      window.document.body.style.overflow = previousOverflow;
      opener?.focus();
    };
  }, [onClose, opener]);

  return (
    <div
      className={`${variant}-overlay no-print`}
      data-testid={`${variant}-overlay`}
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <aside
        className={`${variant}-drawer`}
        id={drawerId}
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={dialogLabel}
        aria-labelledby={dialogLabel ? undefined : titleId}
      >
        <header className={`${variant}-drawer-header`}>
          <div>
            <span className="section-kicker">{kicker}</span>
            <h2 id={titleId}>{title}</h2>
          </div>
          <div className="drawer-header-actions">
            <button type="button" className="drawer-close" aria-label={closeLabel} onClick={onClose}>
              ×
            </button>
            {headerAction}
          </div>
        </header>
        <div className={`${variant}-drawer-content`}>{children}</div>
      </aside>
    </div>
  );
}

/** Analysis settings use the same dialog, focus trap and close behavior as Planner Config. */
export function AnalysisSettings({ title, children }: { title: string; children: ReactNode }) {
  const [opener, setOpener] = useState<HTMLButtonElement | null>(null);
  const close = useCallback(() => setOpener(null), []);
  const id = useId();
  return <>
    <button type="button" className="button secondary no-print" aria-haspopup="dialog" aria-expanded={!!opener} onClick={e => setOpener(e.currentTarget)}>Advanced settings</button>
    {opener && <RightSideDrawer variant="scenario-controls" drawerId={id} titleId={`${id}-title`} title={`${title} settings`} kicker="Temporary assumptions" closeLabel="Close advanced settings" opener={opener} onClose={close}>
      <div className="analysis-settings">{children}</div>
    </RightSideDrawer>}
  </>;
}
