"use client";

import { Suspense, useEffect, useRef, useState, useTransition, type MouseEvent as ReactMouseEvent } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { cn } from "@/lib/cn";
import { DEFAULT_PERSONA_ID, getPersona, PERSONAS, type Persona, type PersonaKind } from "@/data/personas";
import { switchPersonaAction } from "@/app/actions/auth";
import type { NavCounts } from "@/lib/review/nav-counts";
import { plural } from "@/lib/format";
import { NAV_COUNTS_EVENT } from "@/lib/nav-refresh";
import { NavProgress } from "@/components/nav-progress";
import { preloadReviewWorkspace } from "@/components/review/review-loader";

/** The live demo's pages in workflow order: write and check → franchise queue → owners answer → approved emails stay watched → the sources behind it all. */
const links = [
  { href: "/", label: "Overview" },
  { href: "/review", label: "Review" },
  { href: "/queue", label: "Queue" },
  { href: "/inbox", label: "Owner inbox" },
  { href: "/approved", label: "Approved" },
  { href: "/sources", label: "Registry" },
];

/**
 * Backup pages for questions. What the deck already explains (how it works, why it matters, brand definitions, impact,
 * research notes, the integration API) is left out of the menu; those routes still answer by URL.
 */
const more = [
  { href: "/rollout", label: "Rollout check", note: "One email, every hotel: see where the same words pass and where they don't" },
  { href: "/voice", label: "Same facts, different voice", note: "W and Courtyard side by side; wording by reader; what stays locked" },
  { href: "/evaluate", label: "Evaluate", note: "Catch rate, false alarms and failure modes by test set" },
  { href: "/data-sources", label: "Data sources", note: "Inventory, freshness, authority map and owners" },
];

/** Which live count each workflow link carries, and how it reads aloud and on hover. Drift is the one that is a problem, so it gets the warm tone. */
const COUNT_FOR: Record<string, { key: keyof NavCounts; say: (n: number) => string; attention?: boolean }> = {
  "/queue": { key: "queue", say: (n) => `${n} waiting on you` },
  "/inbox": { key: "inbox", say: (n) => `${plural(n, "open ticket or alert", "open tickets and alerts")}` },
  "/approved": { key: "approved", say: (n) => `${plural(n, "approved email has", "approved emails have")} drifted`, attention: true },
};

const isActive = (pathname: string, href: string) => (href === "/" ? pathname === "/" : pathname === href || pathname.startsWith(`${href}/`));

function MoreMenu({ pathname }: { pathname: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const active = more.some((m) => isActive(pathname, m.href));
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative flex shrink-0 xl:self-stretch">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        className={cn(
          "relative flex h-10 items-center gap-1 px-2.5 text-sm whitespace-nowrap transition-colors focus-visible:-outline-offset-2 after:absolute after:inset-x-2.5 after:bottom-0 after:h-[3px] after:bg-accent-bright xl:h-full",
          active ? "font-medium text-white after:block" : "text-on-ink-soft after:hidden hover:text-white hover:after:block hover:after:bg-on-ink-line",
          open && "bg-white/10 text-white",
        )}
      >
        More <span aria-hidden>▾</span>
      </button>
      {open && (
        <ul className="on-paper pop-in absolute top-full right-0 z-40 mt-1 w-80 rounded-xl border border-line-strong bg-paper p-1 shadow-xl">
          {more.map((m) => (
            <li key={m.href}>
              <Link
                href={m.href}
                onClick={() => setOpen(false)}
                aria-current={isActive(pathname, m.href) ? "page" : undefined}
                className={cn(
                  "block rounded-sm border-l-2 px-3 py-2 hover:bg-canvas",
                  isActive(pathname, m.href) ? "border-accent bg-canvas" : "border-transparent",
                )}
              >
                <span className="block text-sm font-medium text-ink">{m.label}</span>
                <span className="block font-label text-xs leading-snug text-muted">{m.note}</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const KIND_DOT: Record<PersonaKind, string> = {
  marketer: "bg-accent",
  reviewer: "bg-brand-w",
  owner: "bg-clarify",
  admin: "bg-escalate",
};

/** The same four kinds on the ink masthead, lightened so each dot still reads against it. */
const KIND_DOT_ON_INK: Record<PersonaKind, string> = {
  marketer: "bg-accent-bright",
  reviewer: "bg-[#e879f9]",
  owner: "bg-[#fbbf24]",
  admin: "bg-[#fb7185]",
};

function ActingAsMenu({ persona }: { persona?: Persona }) {
  const current = persona ?? getPersona(DEFAULT_PERSONA_ID);
  const [open, setOpen] = useState(false);
  const [pending, startTransition] = useTransition();
  const [target, setTarget] = useState<string | null>(null);
  const router = useRouter();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && setOpen(false);
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const selectPersona = (id: string) => {
    if (id === current.id) {
      setOpen(false);
      return;
    }
    setTarget(id);
    startTransition(async () => {
      try {
        await switchPersonaAction(id);
        router.refresh();
      } catch (error) {
        // Keep the current persona and a usable menu rather than falling through to the error boundary.
        console.error("Could not switch persona", error);
      } finally {
        setOpen(false);
      }
    });
  };

  const groups: Array<{ heading: string; kind: PersonaKind; list: typeof PERSONAS }> = [
    { heading: "Marketers", kind: "marketer", list: PERSONAS.filter((p) => p.kind === "marketer") },
    { heading: "Reviewer", kind: "reviewer", list: PERSONAS.filter((p) => p.kind === "reviewer") },
    { heading: "Owners", kind: "owner", list: PERSONAS.filter((p) => p.kind === "owner") },
    { heading: "Admin", kind: "admin", list: PERSONAS.filter((p) => p.kind === "admin") },
  ];

  return (
    <div ref={ref} className="relative ml-auto xl:ml-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="true"
        onClick={() => setOpen(!open)}
        disabled={pending}
        title={`Acting as: ${current.label} (${current.kind})`}
        className={cn(
          "flex min-h-10 items-center gap-2 rounded-md border border-on-ink-line bg-white/5 px-2.5 py-1.5 text-xs transition-colors hover:border-on-ink-soft hover:bg-white/10 sm:min-h-0",
          open && "border-on-ink-soft bg-white/10",
        )}
      >
        <span className="sr-only">Acting as:</span>
        <span aria-hidden className={cn("size-2 shrink-0 rounded-full ring-2 ring-white/25", KIND_DOT_ON_INK[current.kind], pending && "animate-pulse")} />
        <span className="max-w-[92px] truncate font-medium text-white sm:max-w-[200px] xl:max-w-[196px]">{current.label}</span>
        <span className="sr-only">({current.kind})</span>
        <span aria-hidden className="text-on-ink-soft">▾</span>
      </button>

      {open && (
        <div className="on-paper pop-in absolute right-0 z-40 mt-2 max-h-[85vh] w-80 overflow-y-auto rounded-xl border border-line-strong bg-paper shadow-xl">
          <div className="p-1">
            {groups.map((g) => (
              <div key={g.heading} className="mb-2 last:mb-0">
                <div className="flex items-center gap-1.5 border-b border-line px-2.5 pt-1.5 pb-1 font-label text-xs text-muted">
                  <span aria-hidden className={cn("size-2 rounded-full", KIND_DOT[g.kind])} />
                  {g.heading}
                </div>
                <div className="mt-0.5 space-y-px">
                  {g.list.map((p) => {
                    const active = p.id === current.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => selectPersona(p.id)}
                        className={cn(
                          "w-full rounded-sm border-l-2 px-2.5 py-1.5 text-left transition-colors hover:bg-canvas",
                          active ? "border-accent bg-canvas" : "border-transparent",
                        )}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className={cn("text-sm", active ? "font-medium text-accent" : "text-ink")}>
                            {p.label}
                          </span>
                          {pending && target === p.id ? (
                            <span className="flex items-center gap-1.5 font-label text-xs text-accent">
                              <span aria-hidden className="busy-mark" />
                              Switching…
                            </span>
                          ) : (
                            active && <span className="text-xs text-accent">✓</span>
                          )}
                        </div>
                        <div className="font-label text-xs leading-snug text-muted">{p.note}</div>
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
          <div className="border-t border-line bg-canvas px-3 py-2 font-label text-xs text-muted">
            Simulated sign-in for this demo — production uses SSO; no passwords here.
          </div>
        </div>
      )}
    </div>
  );
}

/** Primary links, with More at the end of the same row. Below xl they sit in their own horizontally scrolling row: keep the active link in view and fade the right edge while more links are hidden. */
function PrimaryLinks({ pathname, counts }: { pathname: string; counts?: NavCounts }) {
  const navRef = useRef<HTMLElement>(null);
  const [moreRight, setMoreRight] = useState(false);
  // The link just clicked takes the underline at once (styled in globals.css); the page it opens follows a round trip
  // later. Marked on the DOM rather than in state, and cleared once the new page is committed.
  const onLinkClick = (e: ReactMouseEvent<HTMLAnchorElement>, href: string) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || isActive(pathname, href)) return;
    const nav = navRef.current;
    nav?.querySelectorAll("[data-clicked]").forEach((el) => el.removeAttribute("data-clicked"));
    e.currentTarget.setAttribute("data-clicked", "");
    nav?.setAttribute("data-navigating", "");
  };
  useEffect(() => {
    const nav = navRef.current;
    nav?.removeAttribute("data-navigating");
    nav?.querySelectorAll("[data-clicked]").forEach((el) => el.removeAttribute("data-clicked"));
  }, [pathname]);

  useEffect(() => {
    const nav = navRef.current;
    if (!nav) return;
    const update = () => setMoreRight(nav.scrollLeft + nav.clientWidth < nav.scrollWidth - 1);
    update();
    nav.addEventListener("scroll", update, { passive: true });
    window.addEventListener("resize", update);
    return () => {
      nav.removeEventListener("scroll", update);
      window.removeEventListener("resize", update);
    };
  }, []);

  // On route change, scroll the row itself (never the page) so the active link is visible.
  useEffect(() => {
    const nav = navRef.current;
    const active = nav?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!nav || !active || nav.scrollWidth <= nav.clientWidth) return;
    const left = active.offsetLeft - nav.offsetLeft;
    const right = left + active.offsetWidth;
    if (left >= nav.scrollLeft && right <= nav.scrollLeft + nav.clientWidth) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    nav.scrollTo({ left: Math.max(0, left - (nav.clientWidth - active.offsetWidth) / 2), behavior: reduce ? "auto" : "smooth" });
  }, [pathname]);

  return (
    <div className="order-last -mx-2 flex min-w-0 basis-full items-center xl:order-none xl:mx-0 xl:flex-1 xl:basis-auto xl:self-stretch">
      <div className="relative min-w-0 xl:self-stretch">
        <nav ref={navRef} aria-label="Main" className="flex h-full min-w-0 items-center overflow-x-auto [scrollbar-width:none]">
          {links.map((l) => {
            const active = isActive(pathname, l.href);
            const spec = COUNT_FOR[l.href];
            const n = spec && counts ? counts[spec.key] : 0;
            return (
              <Link
                key={l.href}
                href={l.href}
                onClick={(e) => onLinkClick(e, l.href)}
                aria-current={active ? "page" : undefined}
                title={n > 0 ? spec!.say(n) : undefined}
                className={cn(
                  "relative flex h-10 items-center px-2 text-sm whitespace-nowrap transition-colors focus-visible:-outline-offset-2 xl:h-full",
                  "after:absolute after:inset-x-2 after:bottom-0 after:h-[3px] after:bg-accent-bright",
                  active ? "font-medium text-white after:block" : "text-on-ink-soft after:hidden hover:text-white hover:after:block hover:after:bg-on-ink-line",
                )}
              >
                {l.label}
                {n > 0 && (
                  <>
                    <span
                      aria-hidden
                      className={cn(
                        "ml-1.5 inline-flex h-[1.125rem] min-w-[1.125rem] items-center justify-center rounded-full px-1.5 text-[11px] leading-none font-semibold tabular-nums",
                        spec!.attention ? "bg-[#fbbf24] text-ink" : "bg-white/15 text-white",
                      )}
                    >
                      {n}
                    </span>
                    <span className="sr-only">, {spec!.say(n)}</span>
                  </>
                )}
              </Link>
            );
          })}
        </nav>
        <span
          aria-hidden
          className={cn(
            "pointer-events-none absolute inset-y-0 right-0 w-10 bg-linear-to-l from-ink to-transparent transition-opacity xl:hidden",
            moreRight ? "opacity-100" : "opacity-0",
          )}
        />
      </div>
      <MoreMenu pathname={pathname} />
    </div>
  );
}

/** The server's counts on first paint (and after any refresh), then a fresh read on every navigation, when the window regains focus, and on `refreshNavCounts()`. */
function useLiveCounts(pathname: string, initial: NavCounts | undefined, enabled: boolean) {
  const [live, setLive] = useState(initial);
  const [seen, setSeen] = useState(initial);
  if (initial !== seen) {
    setSeen(initial);
    setLive(initial);
  }
  useEffect(() => {
    if (!enabled) return;
    let ctrl = new AbortController();
    const load = () => {
      ctrl.abort();
      ctrl = new AbortController();
      fetch("/api/nav-counts", { cache: "no-store", signal: ctrl.signal })
        .then((r) => (r.ok ? (r.json() as Promise<NavCounts>) : null))
        .then((c) => c && setLive(c))
        .catch(() => {});
    };
    load();
    window.addEventListener("focus", load);
    window.addEventListener(NAV_COUNTS_EVENT, load);
    return () => {
      ctrl.abort();
      window.removeEventListener("focus", load);
      window.removeEventListener(NAV_COUNTS_EVENT, load);
    };
  }, [pathname, enabled]);
  return live;
}

export function SiteNav({ mode, llm, persona, counts }: { mode: "mock" | "llm"; llm?: { local: boolean; model: string }; persona?: Persona; counts?: NavCounts }) {
  const pathname = usePathname();
  // Before sign-in there is nowhere to go and no one to act as: show the wordmark and the mode only.
  const signIn = pathname === "/login";
  const live = useLiveCounts(pathname, counts, !signIn);
  useEffect(() => {
    if (signIn) return;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => window.setTimeout(cb, 1200));
    const cancel = window.cancelIdleCallback ?? window.clearTimeout;
    const id = idle(() => preloadReviewWorkspace());
    return () => cancel(id);
  }, [signIn]);
  return (
    <header className="on-ink no-print sticky top-0 z-30 bg-ink">
      <Suspense fallback={null}>
        <NavProgress />
      </Suspense>
      <div className="mx-auto flex min-h-14 max-w-7xl flex-wrap items-center gap-x-3 px-4 pt-2 sm:px-6 xl:flex-nowrap xl:gap-x-2 xl:pt-0">
        <Link href="/" className="flex shrink-0 items-center gap-2 xl:mr-4" aria-label="ClaimCheck home">
          {/* The mark is the product's own PASS stamp: a ruled box with a tick. Dropped on the narrowest phones so the persona switcher stays on the first row. */}
          <span aria-hidden className="hidden size-[22px] items-center min-[420px]:flex justify-center rounded-[3px] text-[13px] leading-none font-bold text-accent-bright ring-[1.5px] ring-accent-bright ring-inset">
            ✓
          </span>
          <span className="font-display text-xl text-white">
            Claim<span className="text-accent-bright">Check</span>
          </span>
        </Link>
        {!signIn && (
          <>
            <PrimaryLinks pathname={pathname} counts={live} />
            <ActingAsMenu persona={persona} />
          </>
        )}
        {/* Only LLM mode gets a pill: in sample-data mode the banner above the masthead already says so. */}
        {mode === "llm" && (
          <span
            title={`${llm?.local ? `Local model on this machine (Ollama): ${llm.model}. ` : llm ? `Hosted model: ${llm.model}. ` : ""}LLM assists drafting, an extra extraction pass and voice scoring. The verifier is always deterministic.`}
            className={cn(
              "hidden shrink-0 rounded-sm px-2 py-0.5 font-label text-xs text-accent-bright ring-1 ring-accent-bright/60 ring-inset sm:inline-flex",
              signIn && "ml-auto",
            )}
          >
            {llm?.local ? "Local LLM" : "LLM mode"}
            {llm?.local && <span className="hidden 2xl:inline">&nbsp;· {llm.model}</span>}
          </span>
        )}
      </div>
    </header>
  );
}
