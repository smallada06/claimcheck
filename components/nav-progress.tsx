"use client";

import { useEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/** Below this, a page arrives too fast to need a sign that it is coming; the rule would only flicker. */
const SHOW_AFTER_MS = 120;
/** A navigation that never arrives (cancelled, or a link that only downloads a file) lets go of the rule after this. */
const GIVE_UP_MS = 12_000;

/** Is this click a same-site page navigation that the router will run (and that changes the page)? */
export function isPageNavigation(e: MouseEvent): boolean {
  if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false;
  const a = (e.target as Element | null)?.closest?.("a");
  if (!a || !a.href || a.hasAttribute("download") || (a.target && a.target !== "_self")) return false;
  const to = new URL(a.href, window.location.href);
  if (to.origin !== window.location.origin || to.pathname.startsWith("/api/")) return false;
  // Same page (or only a #section on it): nothing new is loading.
  return to.pathname !== window.location.pathname || to.search !== window.location.search;
}

type Run = { phase: "idle" | "waiting" | "loading" | "done"; progress: number; timers: number[]; trickle: number | null };

/**
 * A two-pixel rule along the bottom of the masthead while the next page is on its way. Pages render on the server, so a
 * click waits one round trip; over a slow link that wait gets a visible answer. The rule eases towards the end, then
 * completes and fades once the new page has been committed to the screen.
 *
 * It is driven outside React state on purpose: clicks are read in the capture phase (before the router handles them),
 * and the finish runs in an effect, which only fires for the committed page, never for a render still in flight.
 */
export function NavProgress() {
  const here = `${usePathname()}?${useSearchParams().toString()}`;
  const bar = useRef<HTMLSpanElement>(null);
  const run = useRef<Run>({ phase: "idle", progress: 0, timers: [], trickle: null });

  useEffect(() => {
    const r = run.current;
    const paint = (scale: number, opacity: number, ms: [number, number], delay = 0) => {
      const el = bar.current;
      if (!el) return;
      el.style.transitionDuration = `${ms[0]}ms, ${ms[1]}ms`;
      el.style.transitionDelay = `0ms, ${delay}ms`;
      el.style.scale = `${scale} 1`;
      el.style.opacity = String(opacity);
    };
    const onClick = (e: MouseEvent) => {
      if (!isPageNavigation(e)) return;
      stop(r);
      r.phase = "waiting";
      r.timers.push(
        window.setTimeout(() => {
          r.phase = "loading";
          r.progress = 0.2;
          paint(r.progress, 1, [280, 120]);
          r.trickle = window.setInterval(() => {
            r.progress += (0.9 - r.progress) * 0.12;
            paint(r.progress, 1, [280, 120]);
          }, 280);
        }, SHOW_AFTER_MS),
        window.setTimeout(() => {
          stop(r);
          paint(0, 0, [0, 200]);
        }, GIVE_UP_MS),
      );
    };
    window.addEventListener("click", onClick, true);
    return () => {
      window.removeEventListener("click", onClick, true);
      stop(r);
    };
  }, []);

  // The new page is on screen: finish the rule if it was showing, or quietly stand down if it never needed to.
  useEffect(() => {
    const r = run.current;
    const el = bar.current;
    const was = r.phase;
    stop(r);
    if (was !== "loading" || !el) return;
    r.phase = "done";
    el.style.transitionDuration = "200ms, 260ms";
    el.style.transitionDelay = "0ms, 160ms";
    el.style.scale = "1 1";
    el.style.opacity = "0";
    r.timers.push(
      window.setTimeout(() => {
        r.phase = "idle";
        el.style.transitionDuration = "0ms, 0ms";
        el.style.scale = "0 1";
      }, 450),
    );
  }, [here]);

  return (
    <span
      ref={bar}
      aria-hidden
      className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 origin-left bg-accent-bright opacity-0 transition-[scale,opacity] ease-out [scale:0_1]"
    />
  );
}

function stop(r: Run) {
  r.timers.forEach((id) => window.clearTimeout(id));
  r.timers = [];
  if (r.trickle !== null) window.clearInterval(r.trickle);
  r.trickle = null;
  r.phase = "idle";
}
