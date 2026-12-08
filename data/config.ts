/**
 * Demo-wide constants. The fictional test city is configurable here; every sample property name derives from it.
 * All data under /data is SAMPLE data for a university capstone unless a source's provenance says PUBLIC.
 */
export const CITY = "Riverton";
export const EU_SAMPLE_CITY = "Lisbon";
export const DATA_VERSION = "2026.10-sample.1";
export const SAMPLE_DISCLAIMER = "Sample data for a university capstone — not Marriott data or systems.";
/**
 * The sample registry and demo scenarios are a snapshot with fixed 2026 dates. The sample-data clock (lib/runtime/clock.ts)
 * starts on this date — a Tuesday; the app was verified end to end on that day — so the demo behaves the same whenever it
 * is run. Override with CLAIMCHECK_DEMO_DATE (a YYYY-MM-DD date, or "real" for the real calendar).
 */
export const SAMPLE_DATA_AS_OF = "2026-11-10";
