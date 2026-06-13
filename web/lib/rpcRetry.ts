/**
 * Retry helpers for Mantle Sepolia RPC calls.
 *
 * Mantle Sepolia's indexer has occasional lag that surfaces as:
 *   - "no matching receipts found"
 *   - "could not be found"
 *   - "Transaction receipt with hash … not found"
 *   - "missing trie node" (state lag)
 *   - generic 5xx / connection reset
 *
 * See KNOWN-RPC-ISSUES.md for full documentation of observed quirks.
 */

import {
  type PublicClient,
  type AbiEvent,
  type TransactionReceipt,
  decodeEventLog,
} from "viem";

const RECEIPT_KNOWN_ERRORS = [
  "no matching receipts",
  "could not be found",
  "transaction receipt with hash",
  "missing trie node",
];

function isRetryableError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    RECEIPT_KNOWN_ERRORS.some((pat) => msg.includes(pat)) ||
    msg.includes("network") ||
    msg.includes("timeout") ||
    msg.includes("econnreset") ||
    msg.includes("503") ||
    msg.includes("502")
  );
}

/**
 * Wait for a transaction receipt with exponential back-off retries.
 * Tolerates Mantle Sepolia indexer lag (known quirk).
 */
export async function waitForReceiptWithRetry(
  client: PublicClient,
  hash: `0x${string}`,
  maxAttempts = 15,
  baseDelayMs = 2_000
): Promise<TransactionReceipt> {
  let attempt = 0;
  while (attempt < maxAttempts) {
    try {
      const receipt = await client.waitForTransactionReceipt({
        hash,
        timeout: 60_000,
        confirmations: 1,
      });
      return receipt;
    } catch (err) {
      if (!isRetryableError(err) || attempt >= maxAttempts - 1) {
        throw err;
      }
      const delay = baseDelayMs * Math.pow(1.5, attempt);
      await new Promise((r) => setTimeout(r, delay));
      attempt++;
    }
  }
  throw new Error(`waitForReceiptWithRetry: exhausted ${maxAttempts} attempts for ${hash}`);
}

/**
 * A decoded log entry with typed args extracted via decodeEventLog.
 */
export interface DecodedLogEntry {
  blockNumber: bigint;
  transactionHash: `0x${string}`;
  logIndex: number | null;
  args: Record<string, unknown>;
}

/**
 * Bounded getLogs with per-page retry and a hard cap on scanned blocks.
 * Never scans from genesis – always requires a fromBlock >= 1.
 *
 * Uses the viem getLogs `event` param (which accepts a single AbiEvent) and
 * then decodes args via decodeEventLog. The viem overload for `{ event }` is
 * the cleanest path and keeps full type compatibility.
 *
 * @param client    viem public client
 * @param address   contract address to filter
 * @param event     typed ABI event (from parseAbiItem)
 * @param fromBlock Starting block (must be set – no genesis scans)
 * @param toBlock   Ending block (defaults to "latest")
 * @param pageSize  Blocks per getLogs request (Mantle handles 1000 well)
 * @param maxPages  Hard cap on total pages fetched
 */
export async function getLogsWithRetry(
  client: PublicClient,
  address: `0x${string}` | undefined,
  event: AbiEvent,
  fromBlock: bigint,
  toBlock: bigint | "latest" = "latest",
  pageSize = 1_000n,
  maxPages = 20
): Promise<DecodedLogEntry[]> {
  const latestBlock =
    toBlock === "latest"
      ? await client.getBlockNumber()
      : toBlock;

  const results: DecodedLogEntry[] = [];
  let cursor = fromBlock;
  let page = 0;

  while (cursor <= latestBlock && page < maxPages) {
    const end = cursor + pageSize - 1n < latestBlock ? cursor + pageSize - 1n : latestBlock;

    let attempts = 0;
    while (attempts < 4) {
      try {
        // Use viem's event-typed getLogs overload.
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawLogs = await (client.getLogs as any)({
          address,
          event,
          fromBlock: cursor,
          toBlock: end,
        });

        for (const raw of rawLogs) {
          try {
            const decoded = decodeEventLog({
              abi: [event],
              data: raw.data as `0x${string}`,
              topics: raw.topics as [`0x${string}`, ...`0x${string}`[]],
              strict: false,
            });
            results.push({
              blockNumber: (raw.blockNumber as bigint) ?? 0n,
              transactionHash: raw.transactionHash as `0x${string}`,
              logIndex: typeof raw.logIndex === "number" ? raw.logIndex : null,
              args: (decoded.args ?? {}) as Record<string, unknown>,
            });
          } catch {
            // Skip logs that don't decode (different event on same address)
          }
        }
        break;
      } catch (err) {
        if (!isRetryableError(err) || attempts >= 3) {
          console.error(`[getLogsWithRetry] page ${page} failed:`, err);
          break;
        }
        await new Promise((r) => setTimeout(r, 1_500 * (attempts + 1)));
        attempts++;
      }
    }

    cursor = end + 1n;
    page++;
  }

  return results;
}
