/**
 * npx tsx scripts/send-window.ts [scenario-id …] — print the send-date sensitivity of demo scenarios: the runs of send
 * dates with identical verdicts, the window of workable send dates around the planned date, and what opens and closes
 * it (developer aid; does not change results). With no argument, every scenario.
 */
import { scenarios } from "@/data/scenarios";
import { formatWindow } from "@/lib/dates";
import { staticRegistry } from "@/lib/domain/registry";
import { extractClaims } from "@/lib/extract";
import { sendWindowReport, worstOf } from "@/lib/temporal/send-window";

const ids = process.argv.slice(2);
for (const s of scenarios.filter((x) => !ids.length || ids.includes(x.id))) {
  const t0 = performance.now();
  const claims = extractClaims(s.draft, { registry: staticRegistry, campaign: s.campaign });
  const r = sendWindowReport(claims, s.campaign, staticRegistry);
  const ms = Math.round(performance.now() - t0);
  console.log(`\n== ${s.id} · planned ${r.planned} · range ${formatWindow(r.range)} (${r.rangeEnd}) · ${r.evaluations} verifier runs · ${ms} ms`);
  for (const seg of r.segments) {
    const bad = seg.results.map((v, i) => (v === "PASS" ? null : `${r.claims[i].text} ${seg.reasons[i]}`)).filter(Boolean);
    console.log(`  ${formatWindow({ start: seg.start, end: seg.end }).padEnd(28)} ${worstOf(seg.results).padEnd(8)} ${bad.join(" · ")}`);
  }
  console.log(`  clean on planned date: ${r.cleanOnPlanned} · time-sensitive claims: ${r.timeSensitive.length}/${r.claims.length}`);
  if (r.persistent.length) console.log(`  fail on every date: ${r.persistent.map((p) => `"${p.text}" ${p.reasonCode}`).join(", ")}`);
  console.log(`  window: ${r.window ? formatWindow(r.window) : "—"}${r.nearest ? ` · nearest: ${formatWindow(r.nearest)}` : ""}`);
  for (const c of r.opens) console.log(`  opens ${c.date}: "${c.text}" ${c.from.reasonCode} → ${c.to.reasonCode}${c.source ? ` (${c.source.title} ${c.source.edge})` : ""}`);
  for (const c of r.closes) console.log(`  closes ${c.date}: "${c.text}" ${c.from.reasonCode} → ${c.to.reasonCode}${c.source ? ` (${c.source.title} ${c.source.edge})` : ""}`);
}
