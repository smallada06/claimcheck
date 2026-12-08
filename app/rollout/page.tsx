import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { scenarios } from "@/data/scenarios";
import { RolloutClient } from "@/components/rollout/rollout-client";

export const metadata: Metadata = {
  title: "Rollout check",
  description: "One email, every hotel: see where the same words pass and where they don't",
};

export default function RolloutPage() {
  return (
    <>
      <PageHeader
        title="Rollout check"
        description="One email, every hotel: see where the same words pass and where they don't"
      />
      <RolloutClient scenarios={scenarios} />
    </>
  );
}
