/** About a second of frames: long enough for a store write and the re-render it causes. */
const WATCH_FRAMES = 60;

/** True when the keyboard focus has dropped to the page or to an element that left it. */
export function isFocusLost() {
  const active = document.activeElement;
  return active === null || active === document.body || !active.isConnected;
}

/**
 * Watches the next frames and, if the focus drops to the page (its element was removed or
 * replaced), moves it to the target instead (03 §0). Focus the user moved elsewhere is left alone.
 * Returns a function that stops watching.
 */
export function refocusIfLost(getTarget: () => HTMLElement | null | undefined) {
  let frame = 0;
  let remaining = WATCH_FRAMES;
  const step = () => {
    if (isFocusLost()) {
      const target = getTarget();
      if (target?.isConnected) {
        target.focus();
        return;
      }
    }
    remaining -= 1;
    if (remaining > 0) frame = window.requestAnimationFrame(step);
  };
  frame = window.requestAnimationFrame(step);
  return () => window.cancelAnimationFrame(frame);
}
