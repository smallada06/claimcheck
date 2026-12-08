import type { ComponentProps } from "react";
import { cn } from "@/lib/cn";

/** A ruled panel. `overflow-clip` keeps the tinted header inside the rounded corners without making a scroll container. */
export function Card({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("overflow-clip rounded-xl border border-line-strong bg-paper", className)} {...props} />;
}

/** The shaded section head of a form: a tinted strip that names the panel. */
export function CardHeader({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("border-b border-line-strong bg-canvas px-5 py-3.5", className)} {...props} />;
}

export function CardBody({ className, ...props }: ComponentProps<"div">) {
  return <div className={cn("px-5 py-4", className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<"h2">) {
  return <h2 className={cn("font-heading text-base text-ink", className)} {...props} />;
}
