import type { Metadata } from "next";
import { PageHeader } from "@/components/page-header";
import { ResetDemo } from "@/components/reset-demo";
import { QueueList } from "@/components/queue/queue-list";
import { effectiveRegistry, readState } from "@/lib/runtime/store";
import { buildQueueItems, canViewSubmission } from "@/lib/review/queue";
import { currentPersona } from "@/lib/auth/session";
import { Figure, FigureRow } from "@/components/ui/figures";

export const metadata: Metadata = { title: "Brand review queue" };
export const dynamic = "force-dynamic";

export default async function QueuePage() {
  const persona = await currentPersona();
  const state = readState();
  const registry = effectiveRegistry(state);
  const visibleSubmissions = state.submissions.filter((submission) => canViewSubmission(persona, submission));
  const queueItems = buildQueueItems(visibleSubmissions, registry, state.checks);

  const pendingCount = queueItems.filter((i) => i.submission.status === "pending").length;
  const criticalCount = queueItems.filter((i) => i.riskTier === "critical" && i.submission.status === "pending").length;
  const returnedCount = queueItems.filter((i) => i.submission.status === "returned").length;
  const approvedCount = queueItems.filter((i) => i.submission.status === "approved").length;

  return (
    <>
      <PageHeader
        rule={false}
        title="Franchise promotional email submissions"
        description="Marketers at franchised hotels send checked emails here for brand approval. The riskiest come first. A reviewer can return one with feedback, or approve exactly the text that was submitted and checked."
        actions={<ResetDemo />}
      />

      <FigureRow cols={4} className="mb-12">
        <Figure label="Pending review" value={pendingCount} note="Awaiting brand reviewer" />
        <Figure label="High actionable risk" value={criticalCount} note="Escalations or required email checks" tone={criticalCount ? "escalate" : undefined} />
        <Figure label="Returned for revision" value={returnedCount} note="With reviewer feedback" tone={returnedCount ? "clarify" : undefined} />
        <Figure label="Approved for send" value={approvedCount} note="Audit sealed to chain" tone={approvedCount ? "pass" : undefined} />
      </FigureRow>

      <QueueList
        items={queueItems}
        persona={persona}
        overrideRequests={state.overrideRequests ?? []}
      />
    </>
  );
}
