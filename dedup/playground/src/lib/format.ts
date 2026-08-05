/** Formatting helpers. Shared by server and client components, so nothing server-only here. */

const UNITS = ["B", "KiB", "MiB", "GiB", "TiB", "PiB"];

export function bytes(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  if (value === 0) return "0 B";
  const exponent = Math.min(Math.floor(Math.log(Math.abs(value)) / Math.log(1024)), UNITS.length - 1);
  const scaled = value / Math.pow(1024, exponent);
  // One decimal below a GiB is noise; above it, it is the difference that matters.
  const digits = exponent >= 3 ? 2 : exponent === 0 ? 0 : 1;
  return `${scaled.toFixed(digits)} ${UNITS[exponent]}`;
}

export function percent(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}%`;
}

export function ratio(value: number | null | undefined, digits = 2): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return `${value.toFixed(digits)}×`;
}

export function count(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  return new Intl.NumberFormat("en-US").format(value);
}

export function duration(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || Number.isNaN(ms)) return "—";
  if (ms < 1000) return `${ms} ms`;
  return `${(ms / 1000).toFixed(2)} s`;
}

export function dateTime(iso: string | null | undefined): string {
  if (!iso) return "—";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return "—";
  return parsed.toISOString().replace("T", " ").slice(0, 19) + " UTC";
}

/**
 * How much of the logical volume deduplication removed.
 *
 * Kept separate from compression on purpose. A single "savings" number cannot answer
 * the question a customer actually has — did my data shrink because it repeats, or
 * because it compresses — and this one only ever means the former.
 */
export function dedupReduction(logical: number, unique: number): number {
  if (!logical) return 0;
  return ((logical - unique) / logical) * 100;
}

/** How much compression removed, on top of deduplication. */
export function compressionReduction(unique: number, stored: number): number {
  if (!unique) return 0;
  return ((unique - stored) / unique) * 100;
}
