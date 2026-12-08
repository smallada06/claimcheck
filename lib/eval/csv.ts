import { corpusReports, stripBlind, type EvalFile } from "./load";

const cell = (v: unknown) => {
  const s = String(v ?? "");
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Shared RFC 4180-style quoting for downloadable CSV reports. */
export function csvRows(rows: unknown[][]): string {
  return rows.map((r) => r.map(cell).join(",")).join("\n") + "\n";
}

/** One row per planted mistake and per annotated correct claim, for every corpus set (the combined report is omitted: it repeats main + v2; the blind set has no rows, see stripBlind). */
export function evalToCsv(file: EvalFile): string {
  const header = ["set", "email_id", "email_kind", "brand", "row_type", "item_id", "error_type", "text", "expected", "actual", "caught_or_pass", "exact_verdict", "extracted"];
  const rows: unknown[][] = [];
  for (const report of corpusReports(stripBlind(file))) {
    for (const e of report.emails) {
      for (const p of e.planted) {
        rows.push([report.set, e.id, e.kind, e.brandId, "planted", p.id, p.errorType, p.spans.map((s) => s.text).join(" | "), p.expectedVerdict, p.actual, p.caught, p.correctVerdict, p.extracted]);
      }
      for (const c of e.correct) {
        rows.push([report.set, e.id, e.kind, e.brandId, "correct", "", "", c.text, "PASS", c.actual, !c.falsePositive, c.actual === "PASS", c.extracted]);
      }
    }
  }
  return csvRows([header, ...rows]);
}
