"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { tamperDemoAction } from "@/app/actions/registry";
import { initialState, markResume, STORAGE_KEY, type ReviewState } from "@/components/review/state";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import { RolePrompt } from "@/components/auth/role-prompt";

/** Load an approved email (its exact text and campaign) into the review workspace; the check re-runs on arrival. */
export function ReopenButton({ campaign, draft, reviewer, label = "Re-open in review" }: { campaign: Campaign; draft: EmailDraft; reviewer: string; label?: string }) {
  const router = useRouter();
  return (
    <Button
      size="sm"
      onClick={() => {
        const state: ReviewState = { ...initialState(campaign), draft, draftOrigin: "pasted", reviewer, step: 4, timer: { startedAt: Date.now(), stoppedAt: null } };
        try {
          localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        } catch {
          /* storage blocked: the review page starts fresh instead */
        }
        markResume();
        router.push("/review");
      }}
    >
      {label}
    </Button>
  );
}

/** Demo only: edit the oldest sealed audit record in place, so the chain check visibly fails. */
export function TamperButton({ persona }: { persona?: Persona }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const canTamper = persona ? can(persona, "tamperDemo") : { ok: true as const };
  const disabledReason = !canTamper.ok ? canTamper.reason : undefined;

  return (
    <div className="space-y-2">
      {!canTamper.ok && (
        <RolePrompt
          message="Tampering with the audit trail is restricted to administrators."
          suggestPersonaId={canTamper.suggestPersonaId}
        />
      )}
      <Button
        size="sm"
        variant="secondary"
        disabled={pending || !canTamper.ok}
        title={disabledReason}
        onClick={() =>
          start(async () => {
            await tamperDemoAction();
            router.refresh();
          })
        }
      >
        {pending ? "Editing…" : "Simulate tampering (demo)"}
      </Button>
    </div>
  );
}

/** Run scheduled monitoring on all eligible approved emails now. */
export function RunMonitoringButton({ persona }: { persona?: Persona }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const perm = persona ? can(persona, "runMonitoring") : { ok: true as const };

  return (
    <Button
      variant="secondary"
      size="md"
      disabled={pending || !perm.ok}
      busy={pending}
      title={!perm.ok ? perm.reason : "Check all approved emails for drift, expiring send windows and staleness"}
      onClick={() =>
        start(async () => {
          const { runMonitoringAction } = await import("@/app/actions/monitor");
          await runMonitoringAction();
          router.refresh();
        })
      }
    >
      {pending ? "Running monitoring…" : "Run monitoring now"}
    </Button>
  );
}
