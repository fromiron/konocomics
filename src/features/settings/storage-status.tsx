"use client";

import { ShieldAlertIcon, ShieldCheckIcon } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/design-system/button";
import { refocusIfLost } from "@/lib/focus";
import { settingsStrings } from "@/lib/strings";
import { cn } from "@/lib/utils";

import { SettingsRow } from "./settings-panel";

type PersistState = "unknown" | "persisted" | "not-persisted" | "denied";

const megabytes = new Intl.NumberFormat("ja-JP", { maximumFractionDigits: 1 });

/** A few records weigh less than 0.05 MB; say 「0.1 MB未満」 rather than 「約0 MB」. */
function formatUsage(bytes: number) {
  const value = bytes / 1024 / 1024;
  return value < 0.05 ? null : megabytes.format(value);
}

function storageManager(): StorageManager | undefined {
  return typeof navigator === "undefined" ? undefined : navigator.storage;
}

/** Record count, origin usage, and eviction protection for the local-first data store. */
export function StorageStatus({
  externalCount,
  recordCount,
  storageDegraded,
}: Readonly<{
  externalCount: number;
  recordCount: number;
  storageDegraded: boolean;
}>) {
  const strings = settingsStrings.storageStatus;
  const [persistState, setPersistState] = useState<PersistState>("unknown");
  const [usageBytes, setUsageBytes] = useState<number | null>(null);
  const [requesting, setRequesting] = useState(false);
  const canRequestPersistence = typeof storageManager()?.persist === "function";

  useEffect(() => {
    const storage = storageManager();
    if (storageDegraded || storage === undefined) return;
    let active = true;
    void storage
      .persisted?.()
      .then((persisted) => {
        if (active) {
          setPersistState((current) =>
            current === "unknown" ? (persisted ? "persisted" : "not-persisted") : current,
          );
        }
      })
      .catch(() => undefined);
    void storage
      .estimate?.()
      .then(({ usage }) => {
        if (active && usage !== undefined) setUsageBytes(usage);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [storageDegraded]);

  const requestPersistence = async () => {
    const storage = storageManager();
    if (storage?.persist === undefined || requesting) return;
    // Granted, the button leaves; the keyboard moves to the protection status that replaced it.
    refocusIfLost(() => document.getElementById("settings-storage-protection"));
    setRequesting(true);
    try {
      setPersistState((await storage.persist()) ? "persisted" : "denied");
    } catch {
      setPersistState("denied");
    } finally {
      setRequesting(false);
    }
  };

  const protectionMessage = storageDegraded
    ? settingsStrings.storage.sessionOnly
    : persistState === "persisted"
      ? strings.persisted
      : persistState === "denied"
        ? strings.denied
        : !canRequestPersistence
          ? strings.unsupported
          : persistState === "not-persisted"
            ? strings.notPersisted
            : strings.unknown;
  const ProtectionIcon = persistState === "persisted" ? ShieldCheckIcon : ShieldAlertIcon;

  return (
    <SettingsRow
      action={
        !storageDegraded && persistState !== "persisted" && canRequestPersistence ? (
          <Button
            className="w-full sm:w-fit"
            disabled={requesting}
            onClick={() => void requestPersistence()}
            type="button"
            variant="outline"
          >
            {requesting ? strings.protecting : strings.protect}
          </Button>
        ) : undefined
      }
      description={
        <>
          <p>
            {strings.records(recordCount, externalCount)}
            {usageBytes === null ? null : (
              <>
                <span aria-hidden="true"> · </span>
                <span className="sr-only">、</span>
                {strings.usage(formatUsage(usageBytes))}
              </>
            )}
          </p>
          {usageBytes === null ? null : <p>{strings.usageHelp}</p>}
          <p>{strings.limits}</p>
          <p
            className="flex items-start gap-[var(--space-content)] outline-none"
            id="settings-storage-protection"
            role="status"
            tabIndex={-1}
          >
            {protectionMessage === null ? null : (
              <>
                <ProtectionIcon
                  aria-hidden="true"
                  className={cn(
                    "mt-[var(--space-content-tight)] size-[var(--space-4)] shrink-0",
                    persistState === "persisted" && !storageDegraded
                      ? "text-accent-ink"
                      : "text-text-muted",
                  )}
                />
                <span className="min-w-0">{protectionMessage}</span>
              </>
            )}
          </p>
        </>
      }
      title={strings.title}
    />
  );
}
