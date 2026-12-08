import { Badge } from "@/components/ui/badge";
import type { RecallSeverity } from "@/lib/review/severity";

const TONE = { low: "neutral", medium: "clarify", high: "escalate", critical: "escalate" } as const;

export function SeverityChip({ severity, className }: { severity: RecallSeverity; className?: string }) {
  return <Badge tone={TONE[severity]} className={className}>Severity: {severity}</Badge>;
}
