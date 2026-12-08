/** Node tone follows the legend under the detail grid: trusted (green rule), untrusted (dashed amber), data (plain), not built (dashed). */
const steps = [
  ["Marketer", "sets campaign", "neutral"],
  ["Drafter", "LLM optional", "untrusted"],
  ["Registry", "via connector", "data"],
  ["Draft", "final text", "neutral"],
  ["Extractor", "claims", "trusted"],
  ["Verifier", "deterministic", "trusted"],
  ["Human gate", "approval", "neutral"],
  ["Email platform", "not built", "notBuilt"],
] as const;

const NODE_W = 124;
const NODE_H = 80;
const GAP = 30;
const TOP = 16;
const MID = TOP + NODE_H / 2;

export function ArchitectureDiagram() {
  return (
    <div className="overflow-x-auto rounded-xl border border-line-strong bg-paper px-3 py-4 sm:px-6 sm:py-6" tabIndex={0} role="region" aria-label="Architecture diagram">
      <svg
        role="img"
        aria-labelledby="e18-architecture-title e18-architecture-desc"
        viewBox="0 0 1204 136"
        className="min-w-[960px] w-full"
      >
        <title id="e18-architecture-title">ClaimCheck architecture and proposed email platform handoff</title>
        <desc id="e18-architecture-desc">
          Marketer to optional LLM drafter, proposed registry connector, final draft, claim extractor,
          deterministic verifier, human approval gate, then a dashed proposed email platform handoff.
          The email platform integration is not built and ClaimCheck never sends email.
        </desc>
        <defs>
          <marker id="e18-arrow" markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto" markerUnits="userSpaceOnUse">
            <path d="M0 0 L8 4 L0 8 Z" fill="var(--color-ink-soft)" />
          </marker>
        </defs>
        {steps.map(([name, subtitle, tone], i) => {
          const x = 2 + i * (NODE_W + GAP);
          const dashed = tone === "untrusted" || tone === "notBuilt";
          return (
            <g key={name}>
              <rect
                x={x}
                y={TOP}
                width={NODE_W}
                height={NODE_H}
                rx="3"
                fill="var(--color-paper)"
                stroke={tone === "untrusted" ? "var(--color-clarify)" : tone === "notBuilt" ? "var(--color-muted)" : "var(--color-line-strong)"}
                strokeWidth="1.5"
                strokeDasharray={dashed ? "5 4" : undefined}
              />
              {tone === "trusted" && <rect x={x} y={TOP} width="4" height={NODE_H} fill="var(--color-pass)" />}
              <text x={x + NODE_W / 2} y={MID - 3} textAnchor="middle" fontSize="16" className="font-heading" fill="var(--color-ink)">
                {name}
              </text>
              <text x={x + NODE_W / 2} y={MID + 18} textAnchor="middle" fontSize="12.5" className="font-label" fill="var(--color-ink-soft)">
                {subtitle}
              </text>
              {i < steps.length - 1 && (
                <line
                  x1={x + NODE_W + 3}
                  y1={MID}
                  x2={x + NODE_W + GAP - 3}
                  y2={MID}
                  stroke="var(--color-ink-soft)"
                  strokeWidth="1.5"
                  strokeDasharray={i === 6 ? "4 3" : undefined}
                  markerEnd="url(#e18-arrow)"
                />
              )}
            </g>
          );
        })}
        <text x={2 + 8 * NODE_W + 7 * GAP} y={TOP + NODE_H + 28} textAnchor="end" fontSize="12.5" className="font-label" fill="var(--color-ink-soft)">
          Proposed only · never sends
        </text>
      </svg>
    </div>
  );
}
