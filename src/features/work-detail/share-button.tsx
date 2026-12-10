"use client";

import { Share2Icon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/design-system/button";
import type { SnackbarNotice } from "@/components/layout/snackbar";
import { workDetailStrings } from "@/lib/strings";

type ShareMode = "share" | "copy" | null;

/** Shares the current page through the OS share sheet, or copies its link as a fallback. */
export function ShareButton({
  onNotice,
  title,
}: Readonly<{
  /** The page's single snackbar: a share result replaces any other notice there. */
  onNotice(notice: Omit<SnackbarNotice, "id">): void;
  title: string;
}>) {
  // Resolved after mount so the prerendered markup and the first client render match.
  const [mode, setMode] = useState<ShareMode>(null);

  useEffect(() => {
    queueMicrotask(() =>
      setMode(
        typeof navigator.share === "function"
          ? "share"
          : typeof navigator.clipboard?.writeText === "function"
            ? "copy"
            : null,
      ),
    );
  }, []);

  if (mode === null) return null;

  const share = async () => {
    const url = window.location.href;
    try {
      if (mode === "share") {
        await navigator.share({ title, text: workDetailStrings.share.text(title), url });
        onNotice({ text: workDetailStrings.share.handedOff, tone: "status" });
      } else {
        await navigator.clipboard.writeText(`${workDetailStrings.share.text(title)}\n${url}`);
        onNotice({ text: workDetailStrings.share.copied, tone: "status" });
      }
    } catch (error) {
      // Dismissing the share sheet is not a failure.
      if (!(error instanceof DOMException && error.name === "AbortError")) {
        onNotice({ text: workDetailStrings.share.failed, tone: "error" });
      }
    }
  };

  return (
    <Button
      aria-label={
        mode === "share" ? workDetailStrings.share.action : workDetailStrings.share.copyAction
      }
      className="size-[var(--control-min-size)] shrink-0"
      onClick={() => void share()}
      size="icon"
      type="button"
      variant="outline"
    >
      <Share2Icon aria-hidden="true" className="size-4" />
    </Button>
  );
}
