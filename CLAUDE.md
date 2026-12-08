# ClaimCheck — project notes for Claude

ClaimCheck is a demo-ready POC (MSIS capstone, Indiana University Kelley; sponsor Accenture; target Marriott) that checks
every factual claim in a hotel promo email against an **authority registry** of approved sources, enforcing
*temporal authority*: the source must be approved, in scope for this brand/property/region, and valid on the
send, booking and stay dates. Each claim gets PASS / CLARIFY / ESCALATE with its source and owner.

- **Full spec:** `BUILD_BRIEF.md` (source of truth) plus `SUPPLEMENT_BRIEF.md` (audit + sponsor feedback). Progress: `PROGRESS.md`. Decisions log: `DECISIONS.md`. Audit: `AUDIT_REPORT.md`. Feedback mapping: `FEEDBACK_TRACE.md`.
- **Resuming?** Read `BUILD_BRIEF.md`, `SUPPLEMENT_BRIEF.md`, `PROGRESS.md`, `DECISIONS.md`, run `npm test`, continue from the first unchecked item.
- Stack: Next.js 16 (App Router) + TypeScript strict + Tailwind 4 + Zod + Vitest. Data in `/data`, runtime state in `/.runtime/` (gitignored).
- Package manager: npm 11.21.2+ (`devEngines`). npm 10 crashes on any dependency change; where the default npm is older, run `npx -y npm@11.21.2 install …`.
- Must work offline with no API key (deterministic mock mode). Optional Anthropic LLM via `ANTHROPIC_API_KEY`.
- The verifier (`lib/verify`) is always deterministic and never trusts generator tags; it re-extracts claims from the final text.
- Anti-overfitting: nothing under `/lib` may reference test corpus IDs or exact test strings (enforced by a unit test).
- Brands are config (`data/brand-packs/`); never hard-code a brand id in `/lib`, `/app` or `/components` (enforced by `tests/brand-packs/third-brand.test.ts`).
- After each milestone: `npm run typecheck && npm test && npm run build`, update `PROGRESS.md`, commit.
- Before/after any data or logic change, diff every corpus verdict: `npx tsx scripts/verdict-snapshot.ts /tmp/a.json`, change, then `npx tsx scripts/verdict-snapshot.ts /tmp/b.json /tmp/a.json`. New registry values must not coincide with amounts the corpus uses.

@AGENTS.md
