import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { evalToCsv } from "@/lib/eval/csv";
import { BLIND_CORPUS_SET } from "@/lib/eval/corpus";
import { stripBlind, type EvalFile } from "@/lib/eval/load";
import type { EmailResult, EvalReport, Metrics } from "@/lib/eval/harness";
import { runtimeDir } from "@/lib/runtime/paths";
import { GET } from "@/app/api/eval/route";

const hosted = vi.hoisted(() => ({ file: null as unknown }));
vi.mock("@/lib/eval/load", async (original) => ({
  ...(await original<typeof import("@/lib/eval/load")>()),
  loadHostedEval: () => hosted.file,
}));

/** B11: the /api/eval exports must not carry a blind set's per-email rows. Every row here is an invented fixture. */
const metrics = { emails: 1, plantedTotal: 1, caught: 0, catchRate: 0, falsePositives: 1, correctTotal: 1 } as unknown as Metrics;
const email = (id: string, secret: string): EmailResult =>
  ({
    id,
    kind: "promo",
    brandId: "brand-x",
    subject: `Subject ${id}`,
    planted: [{ id: `${id}-p1`, errorType: "wrong_price", spans: [{ text: `planted ${secret}` }], expectedVerdict: "ESCALATE", actual: "PASS", caught: false, correctVerdict: false, extracted: true }],
    correct: [{ text: `correct ${secret}`, actual: "CLARIFY", falsePositive: true, extracted: true }],
  }) as unknown as EmailResult;
const report = (set: string, secret: string): EvalReport => ({ set, mode: "mock", generatedAt: "2026-11-10T00:00:00.000Z", metrics, emails: [email(`FX-${set}`, secret)] }) as unknown as EvalReport;

const fixture = (): EvalFile => ({
  generatedAt: "2026-11-10T00:00:00.000Z",
  mode: "mock",
  main: report("main", "dev-main-text"),
  holdout: report("holdout", "dev-holdout-text"),
  holdoutQ: report("holdout-q", "dev-q-text"),
  holdoutR: report(BLIND_CORPUS_SET, "BLIND-SECRET-TEXT"),
});

describe("stripBlind (B11)", () => {
  it("drops the blind set's per-email results and keeps its totals; other sets are untouched", () => {
    const file = fixture();
    const out = stripBlind(file);
    expect(out.holdoutR?.emails).toEqual([]);
    expect(out.holdoutR?.metrics).toEqual(metrics);
    expect(out.main).toEqual(file.main);
    expect(out.holdoutQ).toEqual(file.holdoutQ);
    expect(JSON.stringify(out)).not.toContain("BLIND-SECRET-TEXT");
    expect(file.holdoutR?.emails).toHaveLength(1); // the input is not mutated
  });

  it("the CSV has rows for development sets and none for the blind set", () => {
    const csv = evalToCsv(fixture());
    expect(csv).toContain("dev-main-text");
    expect(csv).toContain("dev-q-text");
    expect(csv).not.toContain("BLIND-SECRET-TEXT");
    expect(csv.split("\n").some((line) => line.startsWith(`${BLIND_CORPUS_SET},`))).toBe(false);
  });
});

describe("/api/eval exports (B11)", () => {
  const runtimeFile = () => path.join(runtimeDir(), "eval-latest.json");
  afterEach(() => rmSync(runtimeFile(), { force: true }));

  it("neither the JSON nor the CSV download contains the blind set's rows", async () => {
    mkdirSync(runtimeDir(), { recursive: true });
    writeFileSync(runtimeFile(), JSON.stringify(fixture()));
    const json = await (await GET(new Request("http://test/api/eval?format=json"))).text();
    expect(json).toContain("dev-main-text");
    expect(json).not.toContain("BLIND-SECRET-TEXT");
    expect(JSON.parse(json).holdoutR.metrics).toEqual(metrics);
    const csv = await (await GET(new Request("http://test/api/eval?format=csv"))).text();
    expect(csv).toContain("dev-main-text");
    expect(csv).not.toContain("BLIND-SECRET-TEXT");
  });

  it("the hosted-mode export is stripped the same way", async () => {
    hosted.file = { ...fixture(), mode: "llm" };
    for (const format of ["json", "csv"]) {
      const body = await (await GET(new Request(`http://test/api/eval?mode=hosted&format=${format}`))).text();
      expect(body).toContain("dev-main-text");
      expect(body).not.toContain("BLIND-SECRET-TEXT");
    }
  });
});
