"use server";

import { z } from "zod";
import type { Registry } from "@/lib/domain/registry";
import { effectiveRegistry } from "@/lib/runtime/store";
import { rolloutCheck, type RolloutCheckResult } from "@/lib/review/rollout";
import { AudienceSegment, DateWindow, ISODate } from "@/lib/domain/schemas";

/** The rollout input, with property ids checked against `registry` (the one the check will use). */
const rolloutInputSchema = (registry: Registry) =>
  z.object({
    template: z.object({
      subject: z.string().max(500, "Subject must be 500 characters or fewer"),
      preheader: z.string().max(500, "Preheader must be 500 characters or fewer"),
      body: z.string().max(50000, "Body must be 50,000 characters or fewer"),
    }),
    base: z.object({
      sendDate: ISODate,
      bookingWindow: DateWindow,
      stayWindow: DateWindow,
      audience: z.string().max(1000),
      audienceSegment: AudienceSegment.optional(),
      offerIntent: z.string().max(1000),
    }),
    propertyIds: z
      .array(z.string())
      .min(1, "At least one hotel must be selected")
      .max(20, "Maximum of 20 properties allowed")
      .refine(
        (ids) => {
          const validIds = new Set(registry.properties.map((p) => p.id));
          return ids.every((id) => validIds.has(id));
        },
        { message: "All property IDs must exist in the registry" },
      ),
  });

/**
 * Server action to run a rollout check across multiple hotels.
 * Validates input length caps and property existence in the registry.
 * Checks against the same registry as the review workspace (with demo overrides applied), so "Open in Review" lands on
 * the same answer. Each hotel is checked once, however often it is listed.
 * Does not write runtime state and never sends email.
 */
export async function rolloutAction(input: unknown): Promise<RolloutCheckResult> {
  const registry = effectiveRegistry();
  const parsed = rolloutInputSchema(registry).parse(input);
  return rolloutCheck({
    template: parsed.template,
    base: parsed.base,
    propertyIds: [...new Set(parsed.propertyIds)],
    registry,
  });
}
