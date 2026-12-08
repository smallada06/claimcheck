"use client";

import { useActionState } from "react";
import { Button } from "@/components/ui/button";
import { loginAction, type LoginActionResult } from "@/app/actions/access";

export function LoginForm({ nextPath }: { nextPath: string }) {
  const [state, formAction, isPending] = useActionState<LoginActionResult, FormData>(
    loginAction,
    {},
  );

  return (
    <form action={formAction} className="space-y-4">
      <input type="hidden" name="next" value={nextPath} />
      <div>
        <label htmlFor="access-code" className="block font-label text-[0.8125rem] text-ink-soft">
          Access code
        </label>
        <input
          id="access-code"
          name="code"
          type="password"
          required
          autoFocus
          autoComplete="current-password"
          className="mt-1.5 block min-h-10 w-full rounded-md border border-control bg-paper px-3 py-2 text-sm text-ink placeholder:text-muted focus-visible:border-accent focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent"
          placeholder="Enter access code"
        />
      </div>

      {state?.error && (
        <div
          role="alert"
          aria-live="polite"
          className="rounded-lg bg-escalate-soft px-4 py-3 text-sm font-medium text-escalate ring-1 ring-escalate-line ring-inset"
        >
          {state.error}
        </div>
      )}

      <Button type="submit" disabled={isPending}>
        {isPending ? "Verifying..." : "Sign in"}
      </Button>
    </form>
  );
}
