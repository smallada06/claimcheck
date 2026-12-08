import type { Currency } from "@/lib/domain/schemas";

const SYMBOL: Record<Currency, string> = { USD: "$", EUR: "€" };

/** 289 → "$289"; 12.5 → "$12.50" */
export function formatMoney(amount: number, currency: Currency): string {
  const n = Number.isInteger(amount) ? amount.toLocaleString("en-US") : amount.toFixed(2);
  return `${SYMBOL[currency]}${n}`;
}

/** 1 → "1 claim", 2 → "2 claims"; pass `many` for irregular plurals ("1 entry", "2 entries"). */
export function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}
