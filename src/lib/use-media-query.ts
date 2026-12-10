import { useSyncExternalStore } from "react";

/**
 * Whether a media query matches now, following live changes. Without `matchMedia` (server render,
 * test DOM) it reports `false`, the narrow-screen layout.
 */
export function useMediaQuery(query: string) {
  return useSyncExternalStore(
    (onChange) => {
      if (typeof window.matchMedia !== "function") return () => {};
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => typeof window.matchMedia === "function" && window.matchMedia(query).matches,
    () => false,
  );
}
