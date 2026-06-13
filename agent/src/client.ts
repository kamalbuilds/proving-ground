/**
 * Viem public + wallet clients for Mantle Sepolia.
 *
 * Retry helpers wrap all receipt/getLogs calls to tolerate Mantle RPC indexer
 * lag (see KNOWN-RPC-ISSUES.md at project root).
 *
 * Attribution pattern absorbed from project CLAUDE.md frontend rules and
 * PRD Section 9 (retry + bounded getLogs).
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  type WaitForTransactionReceiptReturnType,
  type Log,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mantleSepolia, AGENT_PRIVATE_KEY } from "./config.js";

// ─── Public client ───────────────────────────────────────────────────────────

export const publicClient = createPublicClient({
  chain: mantleSepolia,
  transport: http(mantleSepolia.rpcUrls.default.http[0]),
});

// ─── Wallet client for Agent A ────────────────────────────────────────────────

export const agentAccount = privateKeyToAccount(AGENT_PRIVATE_KEY);

export const walletClient = createWalletClient({
  account: agentAccount,
  chain: mantleSepolia,
  transport: http(mantleSepolia.rpcUrls.default.http[0]),
});

// ─── Retry helpers ────────────────────────────────────────────────────────────

/**
 * Wait for a transaction receipt with retry on Mantle indexer lag errors.
 * Tolerates: "no matching receipts found", "could not be found", "missing trie node".
 */
export async function waitForReceiptWithRetry(
  hash: `0x${string}`,
  maxAttempts = 20,
  delayMs = 3000
): Promise<WaitForTransactionReceiptReturnType> {
  let attempt = 0;
  while (attempt < maxAttempts) {
    try {
      const receipt = await publicClient.waitForTransactionReceipt({ hash });
      return receipt;
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
      const isLag =
        msg.includes("no matching receipts") ||
        msg.includes("could not be found") ||
        msg.includes("missing trie node") ||
        msg.includes("transaction receipt with hash");

      if (!isLag || attempt >= maxAttempts - 1) {
        console.error("[waitForReceiptWithRetry] fatal error:", err);
        throw err;
      }

      attempt++;
      console.warn(
        `[waitForReceiptWithRetry] indexer lag (attempt ${attempt}/${maxAttempts}), retrying in ${delayMs}ms…`
      );
      await sleep(delayMs);
    }
  }
  throw new Error(`[waitForReceiptWithRetry] gave up after ${maxAttempts} attempts for ${hash}`);
}

/**
 * Get logs bounded from a deploy block (never scans from genesis).
 * Caps at maxPages * 1000 blocks per page.
 * Returns raw viem Log objects; callers parse topics directly.
 *
 * @param deployBlock  Starting block (DEPLOY_BLOCK constant or recent block).
 * @param address      Contract address.
 * @param eventName    Unused — kept in signature for API clarity.
 * @param maxPages     Max pages to scan (default 10 = 10k blocks).
 */
export async function getBoundedLogs(params: {
  deployBlock: bigint;
  address: `0x${string}`;
  abi?: unknown; // accepted for API symmetry, not used
  eventName?: string; // accepted for API symmetry, not used
  maxPages?: number;
}): Promise<Log[]> {
  const { deployBlock, address, maxPages = 10 } = params;
  const pageSize = 1000n;
  const currentBlock = await publicClient.getBlockNumber();
  const toBlock = currentBlock;
  const fromBlock = deployBlock < toBlock ? deployBlock : toBlock - pageSize;

  const results: Log[] = [];

  for (let page = 0; page < maxPages; page++) {
    const start = fromBlock + BigInt(page) * pageSize;
    const end = start + pageSize - 1n < toBlock ? start + pageSize - 1n : toBlock;

    if (start > toBlock) break;

    try {
      const logs = await publicClient.getLogs({
        address,
        fromBlock: start,
        toBlock: end,
      });

      results.push(...logs);
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error(`[getBoundedLogs] page ${page} error (${start}-${end}): ${msg}`);
    }
  }

  return results;
}

// ─── Utility ─────────────────────────────────────────────────────────────────

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}
