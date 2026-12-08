/**
 * npx tsx scripts/explain.ts <email-id> [...] — print every extracted claim and its verdict for corpus emails
 * (developer debugging aid; does not change results).
 */
import { ALL_CORPUS_SETS, loadCorpus } from "@/lib/eval/corpus";
import { checkEmail } from "@/lib/pipeline";

const all = ALL_CORPUS_SETS.flatMap((s) => loadCorpus(s));
for (const id of process.argv.slice(2)) {
  const item = all.find((x) => x.email.id === id);
  if (!item) {
    console.log(`${id}: not found`);
    continue;
  }
  const { claims, verdicts } = checkEmail(item.email.email, item.email.campaign);
  console.log(`\n== ${id}`);
  claims.forEach((c, i) => {
    const v = verdicts[i];
    console.log(`  [${c.part}] "${c.text}" ${c.claimType} ${JSON.stringify(c.value)} -> ${v.result} ${v.reasonCode}`);
  });
}
