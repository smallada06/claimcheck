"use client";

import dynamic from "next/dynamic";
import type { Scenario } from "@/data/scenarios";
import type { Persona } from "@/data/personas";
import type { SubmissionRecord } from "@/lib/runtime/types";
import { Stepper } from "./stepper";

/**
 * What the workspace looks like before its code has run: the same page band, title and progress rail, so the page does
 * not jump when it arrives. Each visit starts at Step 1, so the rail shows Step 1.
 */
function WorkspaceShell() {
  return (
    <div aria-busy="true">
      <div className="page-band mb-8 pb-5! sm:pb-6!">
        <h1 className="font-display text-[1.625rem] leading-tight text-ink sm:text-[2rem]">Check a promotional email before it goes out</h1>
        <Stepper step={1} reachable={(s) => s === 1} onGo={() => {}} />
      </div>
      <div className="overflow-clip rounded-xl border border-line-strong bg-paper" aria-label="Loading the review workspace">
        <div className="space-y-2.5 border-b border-line-strong bg-canvas px-5 py-4">
          <div className="h-4 w-48 rounded-sm bg-line" />
          <div className="h-3.5 w-full max-w-lg rounded-sm bg-line/70" />
        </div>
        <div className="grid gap-x-6 gap-y-5 px-5 py-5 md:grid-cols-2">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="space-y-2">
              <div className="h-3 w-24 rounded-sm bg-line/80" />
              <div className="h-10 rounded-md border border-line bg-paper" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** The workspace is an interactive tool that restores state from localStorage, so it renders client-side only. */
const Workspace = dynamic(() => import("./review-workspace").then((m) => m.ReviewWorkspace), {
  ssr: false,
  loading: () => <WorkspaceShell />,
});

/** Fetch the workspace's code ahead of time (the masthead calls this when the browser is idle), so Review opens at once. */
export function preloadReviewWorkspace() {
  void import("./review-workspace");
}

export function ReviewLoader(props: {
  scenarios: Scenario[];
  llm: boolean;
  persona?: Persona;
  submission?: SubmissionRecord;
}) {
  return <Workspace key={props.submission?.id ?? "local-review"} {...props} />;
}
