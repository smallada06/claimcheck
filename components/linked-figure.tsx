import Link from "next/link";
import type { ReactNode } from "react";
import { Figure } from "@/components/ui/figures";

/**
 * A Figure whose whole cell is the link target. The label keeps the figure-row label colour; the link shows itself on
 * hover and focus (underlined label, focus ring around the whole cell). The link is stretched over the cell rather than
 * wrapping it, because a link may not sit between a `dl` and its `dt`/`dd`.
 */
export function LinkedFigure({ href, label, value, note }: { href: string; label: string; value: ReactNode; note?: ReactNode }) {
  return (
    <Figure
      className="group relative rounded-xs has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-4 has-[a:focus-visible]:outline-accent"
      label={
        <Link href={href} className="underline-offset-2 group-hover:text-accent group-hover:underline after:absolute after:inset-0 focus-visible:outline-none">
          {label}
        </Link>
      }
      value={value}
      note={note}
    />
  );
}
