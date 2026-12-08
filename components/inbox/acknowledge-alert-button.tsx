"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { can } from "@/lib/auth/permissions";
import type { Persona } from "@/data/personas";
import type { MonitoringAlert } from "@/lib/runtime/types";
import { acknowledgeAlertAction } from "@/app/actions/monitor";

export function AcknowledgeAlertButton({
  alert,
  persona,
}: {
  alert: MonitoringAlert;
  persona?: Persona;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const perm = persona ? can(persona, "acknowledgeAlert", { alert }) : { ok: true as const };

  return (
    <Button
      size="sm"
      variant="secondary"
      disabled={pending || !perm.ok}
      title={!perm.ok ? perm.reason : "Acknowledge this alert"}
      aria-label={`Acknowledge ${alert.kind} alert for ${alert.subject}`}
      onClick={() =>
        start(async () => {
          await acknowledgeAlertAction({ alertId: alert.id });
          router.refresh();
        })
      }
    >
      {pending ? "Acknowledging\u2026" : "Acknowledge"}
    </Button>
  );
}
