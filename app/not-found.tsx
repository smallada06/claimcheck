import type { Metadata } from "next";
import { ButtonLink } from "@/components/ui/button";
import { StatusPage } from "@/components/status-page";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <StatusPage kicker="404" title="Page not found" description="That page doesn't exist in this demo.">
      <div className="flex flex-wrap gap-2">
        <ButtonLink href="/">Overview</ButtonLink>
        <ButtonLink href="/review" variant="secondary">
          Start a review
        </ButtonLink>
      </div>
    </StatusPage>
  );
}
