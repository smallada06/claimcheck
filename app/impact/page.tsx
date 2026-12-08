import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { EmptyState } from "@/components/empty-state";
import { ImpactClient } from "@/components/impact/impact-client";
import { loadHoldoutRFirstRun, loadHoldoutRLlmFirstRun } from "@/lib/eval/load";
import { TARGETS } from "@/lib/eval/harness";
import { measuredFromReport } from "@/lib/impact/model";

export const metadata: Metadata = {
  title: "Impact model",
  description: "Review time and cost under stated assumptions, using the routing measured on blind Holdout R, the first run of the final checker",
};

export default function ImpactPage() {
  const rules = loadHoldoutRFirstRun();
  const llm = loadHoldoutRLlmFirstRun();
  return (
    <>
      <PageHeader
        title="What the measured numbers would mean for review time"
        description={
          <p>
            The routing figures below are measured on blind Holdout R, the frozen first run of the final checker (the one people would use). Every time and cost figure is an
            assumption you can change. No reviewer was timed in this project, so treat the result as a worked example, not a finding.
          </p>
        }
      />
      {rules && llm ? (
        <ImpactClient
          runs={{
            rules: { label: "Rules only", measured: measuredFromReport(rules.report) },
            llm: { label: "Rules + local model", measured: measuredFromReport(llm.report) },
          }}
          targetMinutes={TARGETS.reviewMinutes}
        />
      ) : (
        <EmptyState title="The Holdout R results are missing">
          This page needs eval-results/first-run-r.json and eval-results/first-run-r-llm.json. Neither run can be shown
          until both files are present.
        </EmptyState>
      )}
    </>
  );
}
