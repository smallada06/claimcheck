import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { scenarios } from "@/data/scenarios";
import { llmConfigured } from "@/lib/llm/config";
import { ReviewLoader } from "@/components/review/review-loader";
import { currentPersona } from "@/lib/auth/session";
import { readState } from "@/lib/runtime/store";
import { canViewSubmission } from "@/lib/review/queue";

export const metadata: Metadata = { title: "Review workspace" };
export const dynamic = "force-dynamic";

export default async function ReviewPage({ searchParams }: { searchParams: Promise<{ submission?: string }> }) {
  const persona = await currentPersona();
  const { submission: submissionId } = await searchParams;
  const submission = submissionId ? readState().submissions.find((s) => s.id === submissionId) : undefined;
  if (submissionId && (!submission || !canViewSubmission(persona, submission))) notFound();
  return (
    <ReviewLoader
      persona={persona}
      scenarios={scenarios}
      llm={llmConfigured()}
      submission={submission}
    />
  );
}
