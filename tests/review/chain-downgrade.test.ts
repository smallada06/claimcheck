import { describe, expect, it } from "vitest";
import { GENESIS, recordDigest, sealAudit, verifyChain } from "@/lib/review/chain";
import type { AuditRecord } from "@/lib/runtime/types";

/** B6: stripping MACs (or every seal) and rehashing must not read as a verified chain. Records here are invented. */
const KEY = "a".repeat(64);
const rec = (id: string, reviewer: string) => ({ id, reviewer, approvedAt: "2026-11-01T00:00:00Z", note: `Invented record ${id}` }) as unknown as AuditRecord;

function chainOf(n: number): AuditRecord[] {
  const out: AuditRecord[] = []; // newest first
  for (let i = 1; i <= n; i++) out.unshift(sealAudit(rec(`AUD-T${i}`, "Pat Example"), out[0]?.recordHash ?? GENESIS, KEY));
  return out;
}

function strip(r: AuditRecord, fields: (keyof AuditRecord)[]): AuditRecord {
  const copy = { ...r } as Record<string, unknown>;
  for (const f of fields) delete copy[f as string];
  return copy as unknown as AuditRecord;
}

/** Re-link and rehash oldest-first, the way an editor without the key would. */
function rehash(newestFirst: AuditRecord[]): AuditRecord[] {
  const oldest = [...newestFirst].reverse();
  let prev = GENESIS;
  const out = oldest.map((r) => {
    const linked = { ...r, prevHash: prev } as AuditRecord;
    const sealed = { ...linked, recordHash: recordDigest(linked) };
    prev = sealed.recordHash;
    return sealed;
  });
  return out.reverse();
}

describe("verifyChain downgrade (B6)", () => {
  it("a fully keyed chain is ok and verified", () => {
    expect(verifyChain(chainOf(3), KEY)).toMatchObject({ ok: true, length: 3, unkeyed: 0, legacy: 0, verified: true });
  });

  it("editing a record, deleting its MAC and every later one, then rehashing is a signature mismatch", () => {
    const chain = chainOf(3); // [3, 2, 1]
    const edited = chain.map((r, i) => (i <= 1 ? strip(i === 1 ? { ...r, reviewer: "Someone else" } : r, ["recordMac"]) : r));
    const check = verifyChain(rehash(edited), KEY);
    expect(check.ok).toBe(false);
    expect(check.brokenAt).toEqual({ id: "AUD-T2", reason: "signature_mismatch" });
  });

  it("stripping every MAC and rehashing is not reported as verified", () => {
    const check = verifyChain(rehash(chainOf(2).map((r) => strip(r, ["recordMac"]))), KEY);
    expect(check).toMatchObject({ ok: true, unkeyed: 2, verified: false });
  });

  it("deleting every seal leaves legacy records, not a verified chain", () => {
    const check = verifyChain(chainOf(2).map((r) => strip(r, ["recordMac", "recordHash", "prevHash"])), KEY);
    expect(check).toMatchObject({ ok: true, length: 0, legacy: 2, verified: false });
  });

  it("older unkeyed records followed by keyed ones still verify the chain, but not fully", () => {
    const chain = chainOf(2);
    const check = verifyChain([chain[0], strip(chain[1], ["recordMac"])], KEY);
    expect(check).toMatchObject({ ok: true, length: 2, unkeyed: 1, verified: false });
  });

  it("an empty chain is ok and has nothing to verify", () => {
    expect(verifyChain([], KEY)).toMatchObject({ ok: true, length: 0, verified: false });
  });
});
