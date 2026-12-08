"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { findPersona } from "@/data/personas";
import { switchPersonaAction } from "@/app/actions/auth";
import { Button } from "@/components/ui/button";

export function RolePrompt({
  message,
  suggestPersonaId,
  suggestPersonaIds,
  suggestLabel,
  className,
}: {
  message: string;
  suggestPersonaId?: string;
  /** Several roles to offer at once (one button each); `suggestLabel` applies only to a single suggestion. */
  suggestPersonaIds?: string[];
  suggestLabel?: string;
  className?: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();

  const ids = suggestPersonaIds ?? (suggestPersonaId ? [suggestPersonaId] : []);
  const labelFor = (id: string) => (ids.length === 1 && suggestLabel) || findPersona(id)?.label;

  return (
    <div className={className ?? "rounded-lg bg-canvas px-4 py-3 text-sm ring-1 ring-line ring-inset"}>
      <p className="mb-2.5 leading-6 text-ink">{message}</p>
      {ids.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {ids.map((id) => (
            <Button
              key={id}
              type="button"
              size="sm"
              variant="secondary"
              // A long persona name wraps instead of running out of a narrow panel.
              className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal"
              disabled={pending}
              busy={pending}
              onClick={() => {
                startTransition(async () => {
                  await switchPersonaAction(id);
                  router.refresh();
                });
              }}
            >
              {pending ? "Switching…" : `Act as ${labelFor(id) ?? "required role"}`}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
