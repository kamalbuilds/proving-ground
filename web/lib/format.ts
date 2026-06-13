/**
 * Formatting utilities for display.
 */

/** Format a bigint score (0..1e18) as a percentage string, e.g. "73.4%" */
export function formatScore(score: bigint): string {
  const pct = Number(score) / 1e16; // 1e18 -> 100.00
  return `${pct.toFixed(1)}%`;
}

/** Format a bigint wei amount as MNT with 4 decimal places. */
export function formatMNT(wei: bigint): string {
  const mnt = Number(wei) / 1e18;
  return `${mnt.toFixed(4)} MNT`;
}

/** Shorten a hex address or hash for display: 0x1234…5678 */
export function shortenHex(hex: string, chars = 4): string {
  if (!hex || hex.length < chars * 2 + 2) return hex;
  return `${hex.slice(0, chars + 2)}…${hex.slice(-chars)}`;
}

/** Return a Mantle Sepolia explorer URL for a transaction. */
export function explorerTxUrl(txHash: string): string {
  return `https://explorer.sepolia.mantle.xyz/tx/${txHash}`;
}

/** Return a Mantle Sepolia explorer URL for an address. */
export function explorerAddrUrl(addr: string): string {
  return `https://explorer.sepolia.mantle.xyz/address/${addr}`;
}

/** Normalise an int128 score (1e18-scaled) to a -100..100 display value. */
export function formatDecisionScore(raw: bigint, decimals = 18): string {
  const divisor = BigInt(10 ** decimals);
  const n = Number(raw) / Number(divisor);
  const pct = (n * 100).toFixed(1);
  return raw >= 0n ? `+${pct}` : pct;
}
