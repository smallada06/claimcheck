"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { runFabricationAction } from "@/app/actions/eval";
import { Button } from "@/components/ui/button";

/** Runs the fabrication stress test on the configured model (local Ollama or hosted); `model` names it on the button. */
export function RunFabricationButton({ count, model }: { count: number; model: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      <Button
        variant="secondary"
        disabled={pending}
        busy={pending}
        onClick={() =>
          start(async () => {
            const r = await runFabricationAction();
            setNote(r.ok ? "Saved to this app's runtime folder." : r.error);
            router.refresh();
          })
        }
      >
        {pending ? `Drafting ${count} emails with ${model}…` : `Run the fabrication stress test on ${model}`}
      </Button>
      {note && (
        <span className="text-xs text-ink-soft" role="status">
          {note}
        </span>
      )}
    </span>
  );
}
