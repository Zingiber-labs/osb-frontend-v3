"use client";

import { ArrowLeft, ArrowRight, X } from "lucide-react";
import Image from "next/image";
import { useEffect, useId, useRef, useState, type CSSProperties } from "react";

import {
  CARD_HEIGHT_ESTIMATE,
  EDGE,
  GAP,
  SPOT_PADDING,
  cardPosition,
  unionBox,
  type Box,
} from "./tourGeometry";
import type { TourStep } from "./tourSteps";

type TourOverlayProps = {
  steps: ReadonlyArray<TourStep>;
  stepIndex: number;
  playerName?: string | null;
  onStepChange: (index: number) => void;
  /** Skip or close: ends the tour and stays on the page. */
  onClose: () => void;
  /** Primary button on the last step. */
  onFinish: () => void;
};

type Measurement = {
  stepId: string;
  /** Union of the visible targets in viewport coordinates, or null if none. */
  box: Box | null;
  vw: number;
  vh: number;
};

function visibleTargets(step: TourStep): Element[] {
  const elements: Element[] = [];
  for (const id of step.targets) {
    document.querySelectorAll(`[data-tour="${id}"]`).forEach((el) => {
      const rect = el.getBoundingClientRect();
      // Hidden at this screen size (display: none): nothing to point at.
      if (rect.width === 0 && rect.height === 0) return;
      elements.push(el);
    });
  }
  return elements;
}

function measureTargets(step: TourStep): Box | null {
  return unionBox(
    visibleTargets(step).map((el) => {
      const rect = el.getBoundingClientRect();
      return { top: rect.top, left: rect.left, width: rect.width, height: rect.height };
    }),
  );
}

/** True when the element stays put while the page scrolls. */
function isViewportFixed(el: Element): boolean {
  for (let node: Element | null = el; node; node = node.parentElement) {
    if (getComputedStyle(node).position === "fixed") return true;
  }
  return false;
}

export function TourOverlay({
  steps,
  stepIndex,
  playerName,
  onStepChange,
  onClose,
  onFinish,
}: TourOverlayProps) {
  const step = steps[stepIndex];
  const isFirst = stepIndex === 0;
  const isLast = stepIndex === steps.length - 1;

  const titleId = useId();
  const bodyId = useId();
  const cardRef = useRef<HTMLDivElement>(null);
  const primaryRef = useRef<HTMLButtonElement>(null);
  const [measurement, setMeasurement] = useState<Measurement | null>(null);

  const goNext = () => {
    if (isLast) onFinish();
    else onStepChange(stepIndex + 1);
  };
  const goBack = () => {
    if (!isFirst) onStepChange(stepIndex - 1);
  };

  // Track the target's position: it moves on scroll, on resize, and when
  // images above it finish loading.
  useEffect(() => {
    let frame = 0;
    const measure = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        setMeasurement({
          stepId: step.id,
          box: measureTargets(step),
          vw: window.innerWidth,
          vh: window.innerHeight,
        });
      });
    };

    // Bring the target into view, leaving room for the card where possible.
    // Targets in a fixed layer (the desktop home scene, the navbar on scroll)
    // do not move with the page, so scrolling would not help them.
    const targets = visibleTargets(step);
    const box = measureTargets(step);
    if (box && !targets.some(isViewportFixed)) {
      const vh = window.innerHeight;
      const needed = CARD_HEIGHT_ESTIMATE + GAP + EDGE;
      const offScreen = box.top < EDGE || box.top + box.height > vh - EDGE;
      const noRoomForCard =
        vh - (box.top + box.height) < needed && box.top - EDGE < needed;
      if (offScreen || noRoomForCard) {
        const reduceMotion = window.matchMedia(
          "(prefers-reduced-motion: reduce)",
        ).matches;
        window.scrollTo({
          top: window.scrollY + box.top - EDGE * 2,
          behavior: reduceMotion ? "auto" : "smooth",
        });
      }
    }

    measure();
    window.addEventListener("scroll", measure, { passive: true });
    window.addEventListener("resize", measure);
    const observer =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(document.body);

    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", measure);
      window.removeEventListener("resize", measure);
      observer?.disconnect();
    };
  }, [step]);

  // Move keyboard focus to the main action on every step.
  useEffect(() => {
    primaryRef.current?.focus({ preventScroll: true });
  }, [stepIndex]);

  // Keyboard: Escape skips, arrows move between steps, Tab stays in the card.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onClose();
      } else if (event.key === "ArrowRight") {
        event.preventDefault();
        if (isLast) onFinish();
        else onStepChange(stepIndex + 1);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        if (!isFirst) onStepChange(stepIndex - 1);
      } else if (event.key === "Tab") {
        const focusable = cardRef.current?.querySelectorAll<HTMLElement>("button");
        if (!focusable || focusable.length === 0) return;
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const current = document.activeElement;
        const inside = cardRef.current?.contains(current) ?? false;
        if (event.shiftKey && (!inside || current === first)) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && (!inside || current === last)) {
          event.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [stepIndex, isFirst, isLast, onStepChange, onClose, onFinish]);

  const current = measurement?.stepId === step.id ? measurement : null;
  const box = current?.box ?? null;
  // A targeted step waits for its first measurement so the card does not
  // flash in the middle of the screen before jumping next to the target.
  const ready = step.targets.length === 0 || current !== null;

  const name = playerName?.trim() || "pilot";
  const title = step.title.replace("{name}", name);

  // With no target the spotlight collapses to a point, so its shadow dims
  // the whole screen.
  const spotlightStyle: CSSProperties = box
    ? {
        top: box.top - SPOT_PADDING,
        left: box.left - SPOT_PADDING,
        width: box.width + SPOT_PADDING * 2,
        height: box.height + SPOT_PADDING * 2,
        outlineStyle: "solid",
      }
    : { top: "50%", left: "50%", width: 0, height: 0, outlineStyle: "none" };

  const card = (
    <div
      ref={cardRef}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={bodyId}
      className="pointer-events-auto relative overflow-hidden rounded-2xl border border-orange-400/60 bg-linear-to-br from-[#2d1710] via-[#160d0b] to-[#080506] p-5 text-white shadow-[0_24px_70px_rgba(0,0,0,0.7),0_0_24px_rgba(255,107,47,0.25)]"
    >
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(circle_at_top_left,rgba(255,114,45,0.22),transparent_40%),radial-gradient(circle_at_top_right,rgba(34,211,238,0.14),transparent_38%)]" />

      <div className="relative">
        <button
          type="button"
          onClick={onClose}
          className="absolute right-0 top-0 inline-flex items-center gap-1 rounded-full border border-white/25 px-2.5 py-1 text-[11px] font-bold uppercase tracking-wider text-white/70 transition hover:border-white/60 hover:text-white focus-visible:outline-2 focus-visible:outline-secondary-cyan"
        >
          {isLast ? "Close" : "Skip tour"}
          <X className="size-3.5" aria-hidden="true" />
        </button>

        <div className="flex items-center gap-3">
          <Image
            src="/img/menu/avatar2.png"
            alt=""
            width={48}
            height={48}
            className="size-12 shrink-0 rounded-full border border-secondary-cyan/60 bg-black/40 object-contain"
          />
          <span className="whitespace-nowrap rounded-full border border-secondary-cyan/60 bg-secondary-cyan/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-[0.18em] text-secondary-cyan">
            Flight guide
          </span>
        </div>

        <h2
          id={titleId}
          className="font-apex mt-4 text-2xl uppercase leading-tight text-primary-orange"
        >
          {title}
        </h2>
        <p id={bodyId} className="mt-2 text-[15px] leading-snug text-white/85">
          {step.body}
        </p>

        <div className="mt-5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="flex items-center gap-1" aria-hidden="true">
              {steps.map((s, index) => (
                <span
                  key={s.id}
                  className={`h-1.5 rounded-full transition-all motion-reduce:transition-none ${
                    index === stepIndex ? "w-5 bg-primary-orange" : "w-1.5 bg-white/30"
                  }`}
                />
              ))}
            </div>
            <span className="text-[11px] font-bold tabular-nums text-white/60">
              <span className="sr-only">Step </span>
              {stepIndex + 1}
              <span aria-hidden="true">/</span>
              <span className="sr-only"> of </span>
              {steps.length}
            </span>
          </div>

          <div className="ml-auto flex items-center gap-2">
            {!isFirst && (
              <button
                type="button"
                onClick={goBack}
                aria-label="Previous step"
                className="inline-flex size-10 items-center justify-center rounded-full border border-secondary-cyan/60 text-secondary-cyan transition hover:bg-secondary-cyan/10 focus-visible:outline-2 focus-visible:outline-secondary-cyan"
              >
                <ArrowLeft className="size-4" aria-hidden="true" />
              </button>
            )}
            <button
              ref={primaryRef}
              type="button"
              onClick={goNext}
              className="inline-flex h-10 items-center gap-2 whitespace-nowrap rounded-full bg-primary-orange px-5 text-sm font-bold uppercase tracking-wide text-white shadow-[0_0_16px_rgba(255,107,47,0.45)] transition hover:bg-[#ff7f3f] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
            >
              {isFirst ? "Show me around" : isLast ? "Go to the Hangar" : "Next"}
              <ArrowRight className="size-4" aria-hidden="true" />
            </button>
          </div>
        </div>
      </div>
    </div>
  );

  return (
    // z-70 sits above the mobile tab bar (z-50) and the daily rewards modal
    // (z-60), which share `.layout`'s stacking context with this overlay.
    <div className="fixed inset-0 z-70" data-testid="tour-overlay">
      {/* Swallows clicks so the page underneath cannot be used mid-tour. */}
      <div className="absolute inset-0" aria-hidden="true" />

      <div
        aria-hidden="true"
        className="pointer-events-none absolute rounded-2xl outline-2 outline-secondary-cyan transition-all duration-300 ease-out motion-reduce:transition-none"
        style={{
          ...spotlightStyle,
          boxShadow:
            "0 0 0 200vmax rgba(4, 6, 12, 0.8), 0 0 24px 2px rgba(45, 255, 254, 0.45)",
        }}
      />

      {ready &&
        (box && current ? (
          <div
            className="absolute transition-[top,left,bottom] duration-300 ease-out motion-reduce:transition-none"
            style={cardPosition(box, current.vw, current.vh)}
          >
            {card}
          </div>
        ) : (
          <div className="pointer-events-none absolute inset-0 flex items-center justify-center p-4">
            <div className="w-full max-w-[420px]">{card}</div>
          </div>
        ))}
    </div>
  );
}
