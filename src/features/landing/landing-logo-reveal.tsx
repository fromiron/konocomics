"use client";

import type { ComponentType } from "react";
import { useLayoutEffect, useRef, useState } from "react";

import { BrandWordmark } from "@/components/nav/brand-wordmark";

const LOGO_REVEAL_MARKER = "logoRevealed";
const LOGO_REVEAL_MARKER_VALUE = "1";
const SIGNATURE_DURATION_MS = 1_400;
/**
 * How long the reveal waits for the display font. A slower font means a slow connection: the
 * wordmark settles static rather than staying transparent until the font arrives (04 §5.1,
 * 2026-12-10 audit [31]).
 */
const FONT_WAIT_LIMIT_MS = 400;
/** Reduced motion keeps the reveal as a short opacity entry instead (04 §5.1). */
const REDUCED_ENTRY_MS = 600;

type LogoRevealPhase = "complete" | "waiting-fonts" | "playing";
type LogoRevealDecision = "undecided" | "claimed" | "settled";

type LandingLogoRevealProps = Readonly<{
  staticPresentation?: boolean;
}>;

function claimLogoReveal(): "claimed" | "consumed" | "unavailable" {
  try {
    const storage = window.sessionStorage;
    const currentMarker = storage.getItem(LOGO_REVEAL_MARKER);

    if (currentMarker !== null) {
      return currentMarker === LOGO_REVEAL_MARKER_VALUE ? "consumed" : "unavailable";
    }

    storage.setItem(LOGO_REVEAL_MARKER, LOGO_REVEAL_MARKER_VALUE);
    return storage.getItem(LOGO_REVEAL_MARKER) === LOGO_REVEAL_MARKER_VALUE
      ? "claimed"
      : "unavailable";
  } catch {
    return "unavailable";
  }
}

export function LandingLogoReveal({ staticPresentation = false }: LandingLogoRevealProps) {
  const [phase, setPhase] = useState<LogoRevealPhase>("complete");
  const [MotionRenderer, setMotionRenderer] = useState<ComponentType | null>(null);
  const [reducedEntry, setReducedEntry] = useState(false);
  const decisionRef = useRef<LogoRevealDecision>("undecided");
  const finishedRef = useRef(false);

  /* eslint-disable react-hooks/set-state-in-effect -- Phase A is a progressive enhancement that must claim and settle before first paint. */
  useLayoutEffect(() => {
    if (staticPresentation) {
      decisionRef.current = "settled";
      finishedRef.current = true;
      // A same-mount switch to the explicit static route must finish before paint.
      setPhase("complete");
      return;
    }

    if (decisionRef.current === "undecided") {
      const claim = claimLogoReveal();
      decisionRef.current = claim === "claimed" ? "claimed" : "settled";
      finishedRef.current = claim !== "claimed";
    }

    if (decisionRef.current !== "claimed" || finishedRef.current) {
      return;
    }

    let active = true;
    let signatureTimer: number | undefined;
    let fontTimer: number | undefined;
    let mediaQuery: MediaQueryList | undefined;
    let listenersAttached = false;

    const removeListeners = () => {
      if (!listenersAttached) return;

      listenersAttached = false;
      for (const eventType of [
        "pointerdown",
        "click",
        "keydown",
        "wheel",
        "scroll",
        "pagehide",
      ] as const) {
        try {
          window.removeEventListener(eventType, finish, true);
        } catch {
          // A partial browser API failure must still leave the final static presentation.
        }
      }
      try {
        mediaQuery?.removeEventListener("change", handleMotionPreferenceChange);
      } catch {
        // The presentation has already settled; cleanup remains best effort.
      }
    };

    const finishSignature = () => {
      if (!active || finishedRef.current) return;

      finishedRef.current = true;
      decisionRef.current = "settled";
      if (signatureTimer !== undefined) {
        window.clearTimeout(signatureTimer);
        signatureTimer = undefined;
      }
      removeListeners();
      setPhase("complete");
    };

    function finish() {
      finishSignature();
    }

    function handleMotionPreferenceChange(event: MediaQueryListEvent) {
      if (event.matches) finishSignature();
    }

    try {
      if (typeof window.matchMedia !== "function") {
        finishSignature();
        return;
      }

      mediaQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
      if (mediaQuery.matches === true) {
        // The claimed reveal becomes an opacity-only entry; the logo itself stays static.
        setReducedEntry(true);
        signatureTimer = window.setTimeout(() => setReducedEntry(false), REDUCED_ENTRY_MS);
        finishedRef.current = true;
        decisionRef.current = "settled";
        setPhase("complete");
        return () => {
          if (signatureTimer !== undefined) window.clearTimeout(signatureTimer);
        };
      }
      if (
        mediaQuery.matches !== false ||
        typeof mediaQuery.addEventListener !== "function" ||
        typeof mediaQuery.removeEventListener !== "function"
      ) {
        finishSignature();
        return;
      }

      listenersAttached = true;
      window.addEventListener("pointerdown", finish, { capture: true, passive: true });
      window.addEventListener("click", finish, { capture: true, passive: true });
      window.addEventListener("keydown", finish, true);
      window.addEventListener("wheel", finish, { capture: true, passive: true });
      window.addEventListener("scroll", finish, { capture: true, passive: true });
      window.addEventListener("pagehide", finish, true);
      mediaQuery.addEventListener("change", handleMotionPreferenceChange);

      // This pre-paint enhancement prevents the final wordmark from flashing before phase A.
      setPhase("waiting-fonts");

      const fontsReady = document.fonts?.ready;
      if (fontsReady === undefined || typeof fontsReady.then !== "function") {
        finishSignature();
        return;
      }

      const fontsInTime = Promise.race([
        fontsReady.then(() => true),
        new Promise<boolean>((resolve) => {
          fontTimer = window.setTimeout(() => resolve(false), FONT_WAIT_LIMIT_MS);
        }),
      ]);
      void fontsInTime.then(
        async (inTime) => {
          window.clearTimeout(fontTimer);
          if (!active || finishedRef.current) return;
          if (!inTime) {
            finishSignature();
            return;
          }
          try {
            const motionModule = await import("./landing-logo-reveal-motion");
            if (!active || finishedRef.current) return;
            setMotionRenderer(() => motionModule.LandingLogoRevealMotion);
            setPhase("playing");
            signatureTimer = window.setTimeout(finishSignature, SIGNATURE_DURATION_MS);
          } catch {
            finishSignature();
          }
        },
        () => finishSignature(),
      );
    } catch {
      finishSignature();
    }

    return () => {
      active = false;
      if (signatureTimer !== undefined) window.clearTimeout(signatureTimer);
      if (fontTimer !== undefined) window.clearTimeout(fontTimer);
      removeListeners();
    };
  }, [staticPresentation]);
  /* eslint-enable react-hooks/set-state-in-effect */

  const motion = phase === "complete" ? "static" : "signature-a";
  const staticLayers = (
    <span className="relative inline-flex text-[length:var(--landing-logo-size,var(--font-size-28))]">
      <BrandWordmark className="landing-logo-reveal__base relative z-0" />
      <span className="landing-logo-reveal__monochrome pointer-events-none absolute inset-0 z-[1] opacity-0">
        <BrandWordmark className="[&>span]:!text-text" decorative />
      </span>
    </span>
  );

  return (
    <div
      className="landing-logo-reveal group/logo grid justify-items-start gap-[var(--space-content-tight)]"
      data-motion={motion}
      data-phase={phase}
      // With reduced motion the two-tone base stays still; only the overlay and the tagline fade
      // (04 §5.1, 2026-12-10 audit [39]).
      {...(reducedEntry ? { "data-reduced-entry": "" } : {})}
    >
      {phase === "playing" && MotionRenderer !== null ? <MotionRenderer /> : staticLayers}
    </div>
  );
}
