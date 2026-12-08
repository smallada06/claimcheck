import type { Campaign, EmailDraft } from "@/lib/domain/schemas";
import { campaignKey } from "./hash";
import { diffSegments, type Segment } from "./staleness";

export interface RevisionDiff {
  subjectChanged: boolean;
  preheaderChanged: boolean;
  bodyChanged: boolean;
  campaignChanged: boolean;
  summary: string;
  bodyAddedWords: number;
  bodyRemovedWords: number;
}

/**
 * Computes difference metadata and word counts between an original draft/campaign and a revised one.
 */
export function computeRevisionDiff(
  oldDraft: EmailDraft,
  oldCampaign: Campaign,
  newDraft: EmailDraft,
  newCampaign: Campaign,
): RevisionDiff {
  const subjectChanged = oldDraft.subject.trim() !== newDraft.subject.trim();
  const preheaderChanged = oldDraft.preheader.trim() !== newDraft.preheader.trim();
  const bodyChanged = oldDraft.body.trim() !== newDraft.body.trim();
  const campaignChanged = campaignKey(oldCampaign) !== campaignKey(newCampaign);

  const bodySegments = diffSegments(oldDraft.body, newDraft.body);
  const countWords = (segs: Segment[], op: Segment["op"]) =>
    segs
      .filter((s) => s.op === op)
      .reduce((acc, s) => acc + (s.text.match(/\S+/g)?.length ?? 0), 0);

  const bodyAddedWords = countWords(bodySegments, "added");
  const bodyRemovedWords = countWords(bodySegments, "removed");

  const parts: string[] = [];
  if (bodyChanged) {
    parts.push(`Body revised (+${bodyAddedWords}, -${bodyRemovedWords} words)`);
  } else {
    parts.push("Body unchanged");
  }
  if (subjectChanged) parts.push("subject updated");
  if (preheaderChanged) parts.push("preheader updated");
  if (campaignChanged) parts.push("campaign settings updated");

  const summary = parts.join("; ");

  return {
    subjectChanged,
    preheaderChanged,
    bodyChanged,
    campaignChanged,
    summary,
    bodyAddedWords,
    bodyRemovedWords,
  };
}
