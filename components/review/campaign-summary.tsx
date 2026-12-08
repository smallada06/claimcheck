import { formatDate, formatWindow } from "@/lib/dates";
import type { Campaign } from "@/lib/domain/schemas";
import { properties } from "@/data/properties";
import { travelerProfiles } from "@/data/traveler-profiles";
import { BrandChip } from "@/components/badges";

export function CampaignSummary({ campaign }: { campaign: Campaign }) {
  const p = properties.find((x) => x.id === campaign.propertyId);
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-ink-soft">
      <span className="[&>span]:px-3 [&>span]:py-1 [&>span]:text-sm"><BrandChip brandId={campaign.brandId} short /></span>
      <span className="font-heading text-sm text-ink">{p?.name}</span>
      {p && <span className="capitalize">{p.operatingModel}</span>}
      <span>Region {campaign.region}</span>
      <span>Send {formatDate(campaign.sendDate)}</span>
      <span>Booking {formatWindow(campaign.bookingWindow)}</span>
      <span>Stay {formatWindow(campaign.stayWindow)}</span>
      {campaign.travelerProfile && <span>Wording for {travelerProfiles[campaign.travelerProfile].label}</span>}
    </div>
  );
}
