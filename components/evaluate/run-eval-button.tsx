"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { runEvalAction } from "@/app/actions/eval";
import { Button } from "@/components/ui/button";

export function RunEvalButton({ llm = false }: { llm?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <span className="inline-flex items-center gap-2">
      {note && <span className="text-xs text-muted">{note}</span>}
      <Button
        variant={llm ? "secondary" : "primary"}
        disabled={pending}
        busy={pending}
        onClick={() =>
          start(async () => {
            const r = await runEvalAction({ llm });
            setNote(r.ok ? [r.note, r.overridesIgnored ? "Ran against the committed registry (demo overrides ignored)." : null].filter(Boolean).join(" ") || null : r.error);
            router.refresh();
          })
        }
      >
        {pending ? (llm ? "Running with LLM…" : "Running every test set…") : llm ? "Run in LLM mode" : "Run evaluation"}
      </Button>
    </span>
  );
}
