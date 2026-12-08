import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import type { EvalFile } from "@/lib/eval/load";

const state = vi.hoisted(() => ({ hosted: null as unknown }));
vi.mock("@/lib/eval/load", async (original) => ({ ...await original<typeof import("@/lib/eval/load")>(), loadHostedEval: () => state.hosted }));
import EvaluatePage from "@/app/evaluate/page";

function visibleText(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(visibleText).join(" ");
  if (!node || typeof node !== "object" || !("props" in node)) return "";
  const props = (node as { props: Record<string, unknown> }).props;
  return [props.title, props.label, props.description, props.children].map(visibleText).join(" ");
}

describe("hosted evaluation tab", () => {
  it("shows the exact command when no hosted result exists", async () => {
    state.hosted = null;
    const tree = await EvaluatePage({ searchParams: Promise.resolve({ mode: "hosted" }) });
    expect(visibleText(tree)).toContain("ANTHROPIC_API_KEY=… npm run eval -- --llm");
  });
  it("shows mode, model, date and mock comparison when hosted result exists", async () => {
    const mock = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "latest.json"), "utf8")) as EvalFile;
    state.hosted = { ...mock, mode: "llm", model: "test-hosted-model", generatedAt: "2026-10-30T12:00:00.000Z" };
    const tree = await EvaluatePage({ searchParams: Promise.resolve({ mode: "hosted" }) });
    const serialized = visibleText(tree);
    expect(serialized).toContain("test-hosted-model");
    expect(serialized).toContain("Mock versus LLM mode");
    expect(serialized).toContain("Oct 30, 2026");
    expect(serialized).toMatch(/LLM-mode run with model\s+test-hosted-model/);
    expect(serialized).not.toMatch(/Hosted model/);
  });
  it("labels recorded local and hosted providers accurately", async () => {
    const mock = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "latest.json"), "utf8")) as EvalFile;
    state.hosted = { ...mock, mode: "llm", provider: "ollama", model: "local-test-model" };
    expect(visibleText(await EvaluatePage({ searchParams: Promise.resolve({ mode: "hosted" }) }))).toContain("Local-model evaluation");
    state.hosted = { ...mock, mode: "llm", provider: "anthropic", model: "hosted-test-model" };
    expect(visibleText(await EvaluatePage({ searchParams: Promise.resolve({ mode: "hosted" }) }))).toContain("Hosted-model evaluation");
  });
  it("doesn't call a run hosted when the file doesn't record its model, and names the sets it lacks", async () => {
    const mock = JSON.parse(readFileSync(path.join(process.cwd(), "eval-results", "latest.json"), "utf8")) as EvalFile;
    const { holdoutE: _e, holdoutF: _f, ...older } = mock;
    state.hosted = { ...older, mode: "llm", generatedAt: "2026-10-27T23:44:44.520Z" };
    const serialized = visibleText(await EvaluatePage({ searchParams: Promise.resolve({ mode: "hosted" }) }));
    expect(serialized).toContain("model not recorded");
    expect(serialized).toContain("does not record its model");
    expect(serialized).toContain("no hosted-model run is recorded");
    expect(serialized).toMatch(/has no results for: .*Holdout E.*Holdout F/);
  });
});
