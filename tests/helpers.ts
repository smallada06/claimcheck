import { readdirSync } from "node:fs";
import path from "node:path";
import type { Campaign, Claim, NormalizedValue } from "@/lib/domain/schemas";
import { loadCorpus, type CorpusItem, type CorpusSet } from "@/lib/eval/corpus";
import { setTestPersona } from "@/lib/auth/session";

let n = 0;

/** Every corpus set committed under data/corpus (new sets are picked up automatically). */
export function allCorpusSets(): CorpusSet[] {
  return readdirSync(path.join(process.cwd(), "data", "corpus")).sort() as CorpusSet[];
}

export function allCorpusItems(): Array<CorpusItem & { set: CorpusSet }> {
  return allCorpusSets().flatMap((set) => loadCorpus(set).map((item) => ({ ...item, set })));
}

/** Build a claim by hand (tests of the verifier must not depend on the extractor). */
export function claim(text: string, claimType: Claim["claimType"], value: NormalizedValue, subjectRefs: string[] = []): Claim {
  n += 1;
  return { id: `t${n}`, part: "body", start: 0, end: text.length, text, sentenceId: `body:${n}`, claimType, value, subjectRefs, confidence: 1, extractor: "rules" };
}

export const money = (
  amount: number,
  extra: Partial<Extract<NormalizedValue, { kind: "money" }>> = {},
): Extract<NormalizedValue, { kind: "money" }> => ({
  kind: "money",
  amount,
  currency: "USD",
  per: "night",
  role: "rate",
  qualifier: "exact",
  ...extra,
});

export const wNov: Campaign = {
  brandId: "w-hotels",
  propertyId: "w-riverton",
  region: "US",
  audience: "Bonvoy members",
  offerIntent: "November weekend",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-20" },
  stayWindow: { start: "2026-11-06", end: "2026-11-22" },
};

export const wHoliday: Campaign = {
  ...wNov,
  offerIntent: "Holiday weekends",
  sendDate: "2026-11-10",
  bookingWindow: { start: "2026-11-10", end: "2026-12-15" },
  stayWindow: { start: "2026-12-18", end: "2027-01-03" },
};

export const cyNov: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-riverton-downtown",
  region: "US",
  audience: "Business travelers",
  offerIntent: "Weekday business stays",
  sendDate: "2026-10-20",
  bookingWindow: { start: "2026-10-20", end: "2026-11-25" },
  stayWindow: { start: "2026-11-02", end: "2026-11-30" },
};

export const cyDec: Campaign = {
  ...cyNov,
  sendDate: "2026-11-05",
  bookingWindow: { start: "2026-11-05", end: "2026-12-10" },
  stayWindow: { start: "2026-12-01", end: "2026-12-17" },
};

export const lisbonDec: Campaign = {
  brandId: "courtyard",
  propertyId: "courtyard-lisbon-sample",
  region: "EU",
  audience: "Leisure travelers",
  offerIntent: "Winter city break",
  sendDate: "2026-11-05",
  bookingWindow: { start: "2026-11-05", end: "2026-12-10" },
  stayWindow: { start: "2026-12-01", end: "2026-12-20" },
};

export function sendIntent(campaign: Campaign, sendDate: string = campaign.sendDate) {
  if (!campaign.audienceSegment) throw new Error("sendIntent needs a campaign with an audience segment");
  return { sendDate, propertyId: campaign.propertyId, audienceSegment: campaign.audienceSegment };
}

/** Inject a persona into the test environment for server actions and permissions. */
export function asPersona(id: string | null) {
  setTestPersona(id);
}
