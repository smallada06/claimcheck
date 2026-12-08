import type { CSSProperties } from "react";
import type { BrandId, Provenance, SourceStatus } from "@/lib/domain/schemas";
import { Badge } from "@/components/ui/badge";
import { brands } from "@/data/brands";

/** Brand text wordmark chip, colored from the brand pack's theme (never a logo). */
export function BrandChip({ brandId, short = false }: { brandId: BrandId; short?: boolean }) {
  const b = brands.find((x) => x.id === brandId);
  if (!b) return <Badge tone="neutral">{brandId}</Badge>;
  const style = { color: b.theme.accent, backgroundColor: b.theme.accentSoft, "--tw-ring-color": `${b.theme.accent}4d` } as CSSProperties;
  return (
    <Badge tone="neutral" style={style}>
      {short ? b.shortName : b.name}
    </Badge>
  );
}

export function StatusBadge({ status }: { status: SourceStatus }) {
  if (status === "approved") return <Badge tone="pass">Approved</Badge>;
  if (status === "draft") return <Badge tone="clarify">Draft</Badge>;
  return <Badge tone="neutral">Retired</Badge>;
}

export function ProvenanceBadge({ provenance }: { provenance: Provenance }) {
  if (provenance.kind === "PUBLIC")
    return (
      <a href={provenance.url} target="_blank" rel="noreferrer" title={provenance.citation} className="no-underline">
        <Badge tone="accent">PUBLIC ↗</Badge>
      </a>
    );
  return (
    <span title={`${provenance.note} Grounded in: ${provenance.groundedIn}`}>
      <Badge tone="neutral">SAMPLE</Badge>
    </span>
  );
}
