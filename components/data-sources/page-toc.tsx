"use client";

import { useEffect, useState } from "react";
import { cn } from "@/lib/cn";

/** Sticky "On this page" list that highlights the section currently in view. */
export function PageToc({ items }: { items: Array<{ href: string; label: string; count?: number }> }) {
  const [active, setActive] = useState(items[0]?.href ?? "");

  useEffect(() => {
    const headings = items.map((t) => document.getElementById(t.href.slice(1))).filter((el): el is HTMLElement => el !== null);
    const onScroll = () => {
      // The last heading that has scrolled above the upper third of the viewport is the current section.
      const line = window.innerHeight / 3;
      let current = headings[0];
      for (const h of headings) if (h.getBoundingClientRect().top <= line) current = h;
      if (current) setActive(`#${current.id}`);
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [items]);

  return (
    <nav aria-label="On this page" className="no-print hidden lg:block">
      <div className="sticky top-[7.5rem] xl:top-[4.5rem]">
        <p className="font-label text-[0.8125rem] leading-7 font-medium text-ink-soft">On this page</p>
        <ol className="mt-3 space-y-0.5 border-l border-line-strong">
          {items.map((t) => (
            <li key={t.href}>
              <a
                href={t.href}
                aria-current={active === t.href ? "location" : undefined}
                className={cn(
                  "-ml-px flex items-center justify-between gap-2 border-l-2 py-1.5 pr-1 pl-4 text-sm transition-colors",
                  active === t.href ? "border-ink font-medium text-ink" : "border-transparent text-ink-soft hover:border-line-strong hover:text-ink",
                )}
              >
                {t.label}
                {t.count !== undefined && <span className="font-label text-[0.8125rem] font-normal text-ink-soft tabular-nums">{t.count}</span>}
              </a>
            </li>
          ))}
        </ol>
      </div>
    </nav>
  );
}
