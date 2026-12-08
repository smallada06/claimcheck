"use client";

import { Button, ButtonLink } from "@/components/ui/button";
import { StatusPage } from "@/components/status-page";

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <StatusPage
      role="alert"
      kicker="Something went wrong"
      kickerTone="escalate"
      title="This page hit an error"
      description={
        <>
          Your saved review is kept in this browser. If demo state looks corrupted, use “Reset demo” on the Owner inbox page.
          {error.digest && <span className="mt-1 block font-mono text-xs">Ref: {error.digest}</span>}
        </>
      }
    >
      <div className="flex flex-wrap gap-2">
        <Button onClick={reset}>Try again</Button>
        <ButtonLink href="/" variant="secondary">
          Overview
        </ButtonLink>
      </div>
    </StatusPage>
  );
}
