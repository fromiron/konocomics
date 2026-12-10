"use client";

import { useReducedMotion } from "motion/react";
import { useEffect, useState } from "react";

const DEFAULT_DURATION_MS = 600;

/**
 * Counts an integer up from 0 to `target` once (04 §6 E). Use it only for real counts, never for
 * Manga DNA values. Disabled or under reduced motion it returns `target` at once; callers keep
 * the final number in the accessible text.
 */
export function useCountUp(target: number, enabled: boolean, durationMs = DEFAULT_DURATION_MS) {
  const reducedMotion = useReducedMotion() === true;
  const animate = enabled && !reducedMotion && target > 0;
  const [value, setValue] = useState(animate ? 0 : target);
  // A run that starts later (the count becomes enabled, or the target changes) starts from 0
  // instead of showing the final number for a frame (2026-12-10 audit [52]).
  const [run, setRun] = useState({ animate, target });
  if (run.animate !== animate || run.target !== target) {
    setRun({ animate, target });
    if (animate) setValue(0);
  }

  useEffect(() => {
    if (!animate) return;
    let frame = 0;
    const startedAt = performance.now();
    const tick = (now: number) => {
      // The first frame's timestamp can precede `startedAt`; a negative progress would count
      // below zero (「-1作品から…」).
      const progress = Math.min(1, Math.max(0, (now - startedAt) / durationMs));
      const eased = 1 - (1 - progress) ** 3;
      setValue(Math.round(target * eased));
      if (progress < 1) frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frame);
  }, [animate, durationMs, target]);

  return animate ? value : target;
}
