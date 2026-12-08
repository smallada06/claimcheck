/**
 * Dev aid: snapshot every claim's verdict on every corpus set, so a data or logic change can be diffed claim by claim.
 *   npx tsx scripts/verdict-snapshot.ts /tmp/before.json
 *   … change something …
 *   npx tsx scripts/verdict-snapshot.ts /tmp/after.json /tmp/before.json   (prints the differences)
 */
import { readFileSync, writeFileSync } from "node:fs";
import { ALL_CORPUS_SETS, loadCorpus } from "@/lib/eval/corpus";
import { checkEmail } from "@/lib/pipeline";

type Row = { part: string; text: string; type: string; result: string; reason: string };

const snapshot: Record<string, Row[]> = {};
for (const set of ALL_CORPUS_SETS) {
  for (const item of loadCorpus(set)) {
    const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);
    snapshot[`${set}/${item.email.id}`] = claims.map((c, i) => ({
      part: c.part,
      text: c.text,
      type: c.claimType,
      result: verdicts[i].result,
      reason: verdicts[i].reasonCode,
    }));
  }
}

const [out, against] = process.argv.slice(2);
if (out) writeFileSync(out, JSON.stringify(snapshot, null, 1));
if (against) {
  const before = JSON.parse(readFileSync(against, "utf8")) as Record<string, Row[]>;
  const key = (r: Row) => `${r.part}|${r.text}`;
  const diffs: string[] = [];
  for (const id of Object.keys(snapshot)) {
    const a = new Map((before[id] ?? []).map((r) => [key(r), r]));
    const b = new Map(snapshot[id].map((r) => [key(r), r]));
    for (const [k, r] of b) {
      const o = a.get(k);
      if (!o) diffs.push(`+ ${id} "${r.text}" ${r.type} → ${r.result} ${r.reason}`);
      else if (o.result !== r.result || o.reason !== r.reason || o.type !== r.type) diffs.push(`~ ${id} "${r.text}" ${o.type} ${o.result} ${o.reason} → ${r.type} ${r.result} ${r.reason}`);
    }
    for (const [k, r] of a) if (!b.has(k)) diffs.push(`- ${id} "${r.text}" ${r.type} ${r.result} ${r.reason}`);
  }
  for (const d of diffs) console.log(d);
  console.log(`${diffs.length} claim-level difference(s).`);
}
