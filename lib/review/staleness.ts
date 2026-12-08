import type { EmailDraft, EmailPart } from "@/lib/domain/schemas";

/**
 * Edit-after-check detection (sponsor feedback F14). Pure and client-safe: the review UI compares the text it checked
 * with the text on screen, marks the results stale and highlights what changed. The hash lock that makes approval
 * refuse changed text lives on the server (lib/review/hash.ts, lib/review/gate.ts).
 */
export interface Segment {
  text: string;
  op: "same" | "added" | "removed";
}

const tokenize = (s: string) => s.match(/\s+|[^\s]+/g) ?? [];

/** Word-level diff (longest common subsequence) of the checked text and the current text. */
export function diffSegments(before: string, after: string): Segment[] {
  const a = tokenize(before);
  const b = tokenize(after);
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
  const out: Segment[] = [];
  const push = (text: string, op: Segment["op"]) => {
    const last = out.at(-1);
    if (last && last.op === op) last.text += text;
    else out.push({ text, op });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      push(a[i], "same");
      i++;
      j++;
    } else if (lcs[i + 1][j] >= lcs[i][j + 1]) push(a[i++], "removed");
    else push(b[j++], "added");
  }
  while (i < n) push(a[i++], "removed");
  while (j < m) push(b[j++], "added");
  return out;
}

const PARTS: EmailPart[] = ["subject", "preheader", "body"];

/** Email parts whose text differs between the checked and the current draft. */
export function changedParts(checked: EmailDraft, current: EmailDraft): EmailPart[] {
  return PARTS.filter((p) => checked[p] !== current[p]);
}

/** A scripted marketer edit used by a demo scenario: insert text right after (or before) an anchor in the body. */
export interface ScenarioEdit {
  label: string;
  after?: string;
  before?: string;
  insert: string;
}

export function applyScenarioEdit(draft: EmailDraft, edit: ScenarioEdit): EmailDraft {
  if (draft.body.includes(edit.insert)) return draft;
  if (edit.after && draft.body.includes(edit.after)) {
    return { ...draft, body: draft.body.replace(edit.after, edit.after + edit.insert) };
  }
  if (edit.before && draft.body.includes(edit.before)) {
    return { ...draft, body: draft.body.replace(edit.before, edit.insert + edit.before) };
  }
  return draft;
}
