# Holdout D author guide

Please create eight **new** email examples using your own wording. Include both available brands and a mix of familiar and unusual error types. Read `data/sources.ts`, `data/links.ts`, `data/properties.ts`, and the decision table on `/how-it-works` for the modeled registry and review rules. You may also use `data/participation.ts` for hotel opt-ins and `data/brand-packs/` for brand voice. Do not read `lib/`, the extractor, or `data/lexicon.ts` while authoring.

## Files and annotations

Use `data/corpus/holdout-v2/emails/HV-01.json` and its matching `data/corpus/holdout-v2/truth/HV-01.json` as the format reference. Put matching filenames under `data/corpus/holdout-d/emails/` and `data/corpus/holdout-d/truth/`. Use IDs `HD-01` through `HD-08` (`HD-\d{2}`); `truth.emailId` must match `email.id`. The email JSON has `id`, `kind: "holdout"`, `brandId`, `campaign` (brand, hotel, region, audience, intent, send/booking/stay dates), and `email` with subject, preheader and body. For an edit-after-check case, add `previousEmail` with the pre-edit subject, preheader and body.

For every deliberate error, add one `planted` entry with a unique ID, `errorType`, expected non-PASS verdict, expected reason, one or more `spans`, and a short note explaining the registry conflict. Each span names `part` (`subject`, `preheader`, or `body`), exact `text` appearing there, and 1-based `occurrence` if repeated. A single mistake repeated in subject and body may have several spans. Annotate supported factual claims in `correct` with part, exact text, claim type and occurrence. Include clean claims to make false flags measurable. Keep the JSON valid and use only facts or deliberate contradictions traceable to the listed registry files.

Commit the complete Holdout D emails and truth files **before** running any evaluation. Record the first run exactly as it comes out, including misses and false positives, in the first-run evidence. Never tune detector code against Holdout D after seeing that run; use a later fresh set to test changes. The loader and evaluate page will pick up `data/corpus/holdout-d/` automatically when files are present.
