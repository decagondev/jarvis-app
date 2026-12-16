import type { Percentiles } from "../../../shared/usage/summary";

const compact = new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 });
const whole = new Intl.NumberFormat();

/** 1,284 below ten thousand, then 12.9K, 4.2M. */
export const count = (n: number) => (n < 10_000 ? whole.format(n) : compact.format(n));

/** Estimated dollars: cents for small amounts, more places below a cent, so a cheap month doesn't read as $0. */
export function usd(n: number): string {
  if (n === 0) return "$0.00";
  if (n < 0.01) return `$${n.toPrecision(2)}`;
  return new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" }).format(n);
}

export const ms = (n: number | null) =>
  n === null ? "—" : n < 10_000 ? `${whole.format(n)} ms` : `${(n / 1000).toFixed(1)} s`;

export const p50p95 = (p: Percentiles) => (p.samples ? `${ms(p.p50)} / ${ms(p.p95)}` : "—");

export const seconds = (s: number) => (s < 120 ? `${Math.round(s)} s` : `${(s / 60).toFixed(1)} min`);
