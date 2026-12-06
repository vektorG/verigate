export function shortAddress(address?: string | null): string {
  if (!address) return "—";
  return `${address.slice(0, 6)}…${address.slice(-4)}`;
}

export function shortHash(hash?: string | null): string {
  if (!hash) return "—";
  return `${hash.slice(0, 10)}…${hash.slice(-6)}`;
}

export function formatAmount(value: string | bigint, decimals = 6): string {
  const raw = typeof value === "bigint" ? value : BigInt(value);
  const base = 10n ** BigInt(decimals);
  const whole = raw / base;
  const fraction = (raw % base).toString().padStart(decimals, "0").replace(/0+$/, "");
  return fraction.length > 0 ? `${whole}.${fraction}` : whole.toString();
}

export function formatUsdc(value: string | bigint): string {
  return `${formatAmount(value, 6)} USDC`;
}

export function formatWeth(value: string | bigint): string {
  return `${formatAmount(value, 18)} WETH`;
}

export function formatLiquidity(value: string | bigint): string {
  const raw = typeof value === "bigint" ? value : BigInt(value);
  if (raw === 0n) return "0";
  const text = raw.toString();
  if (text.length <= 7) return text;
  return `${text.slice(0, 4)}.${text.slice(4, 7)}e${text.length - 1}`;
}

export function timestampToUtc(seconds: string): string {
  return new Date(Number(seconds) * 1000).toISOString().replace(".000Z", "Z");
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return iso;
  const diff = Date.now() - then;
  const days = Math.floor(diff / 86_400_000);
  const hours = Math.floor(diff / 3_600_000);
  const minutes = Math.floor(diff / 60_000);
  if (days > 0) return `${days}d ago`;
  if (hours > 0) return `${hours}h ago`;
  if (minutes > 0) return `${minutes}m ago`;
  return "just now";
}
