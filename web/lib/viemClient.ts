/**
 * Shared viem public client for Mantle Sepolia.
 * Used by all server-side data fetching (API routes, server components).
 *
 * Browser-side: wagmi handles its own client; do not import this module in
 * client components (it would bundle viem's http transport twice).
 */
import { createPublicClient, http } from "viem";
import { TARGET_CHAIN } from "./chain";

export const publicClient = createPublicClient({
  chain: TARGET_CHAIN,
  transport: http(TARGET_CHAIN.rpcUrls.default.http[0], {
    timeout: 30_000,
    retryCount: 3,
    retryDelay: 1_500,
  }),
});
