"use client";

import { PREVIOUS_KEY, STORAGE_KEY } from "@/components/review/state";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { resetDemoAction } from "@/app/actions/registry";
import { Button } from "@/components/ui/button";

/** Clears runtime state (overrides, tickets, approvals, alerts, eval runs) and the saved review. */
export function ResetDemo({ size = "sm" }: { size?: "sm" | "md" } = {}) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [pending, start] = useTransition();
  if (!confirming)
    return (
      <Button variant="secondary" size={size} onClick={() => setConfirming(true)}>
        Reset demo
      </Button>
    );
  return (
    <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg bg-escalate-soft px-3 py-2 text-sm font-medium text-escalate ring-1 ring-escalate-line ring-inset">
      Clear all tickets, overrides and approvals?
      <Button
        size="sm"
        variant="danger"
        disabled={pending}
        busy={pending}
        onClick={() =>
          start(async () => {
            await resetDemoAction();
            try {
              localStorage.removeItem(STORAGE_KEY);
              localStorage.removeItem(PREVIOUS_KEY);
            } catch {
              /* ignore */
            }
            setConfirming(false);
            router.refresh();
          })
        }
      >
        {pending ? "Resetting…" : "Yes, reset"}
      </Button>
      <Button size="sm" variant="ghost" onClick={() => setConfirming(false)}>
        Cancel
      </Button>
    </span>
  );
}
