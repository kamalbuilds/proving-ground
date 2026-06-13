/**
 * Byreal CLI-compatible Mantle plugin.
 *
 * Exposes the same `catalog`/`skill`/`swap` surface as the official
 * byreal-agent-skills CLI against Mantle DEXes (Merchant Moe / Agni).
 *
 * The official byreal-agent-skills CLI targets Solana natively
 * (src/core/solana.ts, api2.byreal.io Solana endpoints). This plugin adds
 * Mantle trading alongside the Solana venue rather than replacing it.
 *
 * Published as an npm package and offered upstream as an ecosystem contribution.
 * Catalog and skill metadata follow the byreal-agent-skills SKILL.md pattern.
 *
 * Attribution:
 *   skill-discovery and catalog/skill self-documentation pattern absorbed from
 *   byreal-agent-skills SKILL.md (MIT / open contribution target).
 */

import { publicClient, walletClient, waitForReceiptWithRetry } from "./client.js";
import { mantleSepolia } from "./config.js";
import type { WalletClient, Account } from "viem";

// ─── Merchant Moe router address (Mantle Sepolia testnet) ─────────────────────

/**
 * Merchant Moe v2 router on Mantle Sepolia.
 * If not yet deployed on testnet, swap calls will fail with a descriptive error
 * rather than silently returning fake results.
 */
const MERCHANT_MOE_ROUTER = (
  process.env.MERCHANT_MOE_ROUTER ?? "0x0000000000000000000000000000000000000000"
) as `0x${string}`;

// ─── Minimal Uniswap-v2-compatible router ABI ─────────────────────────────────

const ROUTER_ABI = [
  {
    type: "function",
    name: "swapExactETHForTokens",
    inputs: [
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "swapExactTokensForTokens",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
      { name: "path", type: "address[]" },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getAmountsOut",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "path", type: "address[]" },
    ],
    outputs: [{ name: "amounts", type: "uint256[]" }],
    stateMutability: "view",
  },
] as const;

// ─── Skill catalog (byreal-compatible format) ─────────────────────────────────

export const MANTLE_PLUGIN_CATALOG = {
  name: "mantle",
  version: "1.0.0",
  description: "Mantle blockchain trading skills for the Byreal agent framework",
  chain: "mantle-sepolia",
  chainId: mantleSepolia.id,
  skills: [
    {
      name: "swap",
      description: "Swap tokens on Mantle DEX (Merchant Moe / Agni)",
      params: ["tokenIn", "tokenOut", "amountIn", "slippageBps"],
    },
    {
      name: "quote",
      description: "Get a DEX quote for a token swap on Mantle",
      params: ["tokenIn", "tokenOut", "amountIn"],
    },
    {
      name: "balance",
      description: "Get MNT or token balance for a wallet on Mantle",
      params: ["address", "token"],
    },
  ],
};

// ─── Skill implementations ────────────────────────────────────────────────────

export interface SwapParams {
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
  slippageBps?: number; // default 50 = 0.5%
  wc?: WalletClient;
}

export interface SwapResult {
  txHash: `0x${string}`;
  amountOut: bigint;
  chain: string;
  dex: string;
}

/**
 * Execute a token swap on Merchant Moe (Mantle's primary DEX).
 * Fails loudly if MERCHANT_MOE_ROUTER is the zero address (not yet deployed).
 */
export async function mantleSwap(params: SwapParams): Promise<SwapResult> {
  const { tokenIn, tokenOut, amountIn, slippageBps = 50 } = params;
  const wc = params.wc ?? walletClient;

  if (MERCHANT_MOE_ROUTER === "0x0000000000000000000000000000000000000000") {
    throw new Error(
      "[MantlePlugin] MERCHANT_MOE_ROUTER not set. Set env MERCHANT_MOE_ROUTER to the Merchant Moe v2 router address on Mantle Sepolia."
    );
  }

  console.log(`[MantlePlugin] Swapping ${amountIn} ${tokenIn} → ${tokenOut}`);

  // Get quote first
  const amounts = (await publicClient.readContract({
    address: MERCHANT_MOE_ROUTER,
    abi: ROUTER_ABI,
    functionName: "getAmountsOut",
    args: [amountIn, [tokenIn, tokenOut]],
  })) as bigint[];

  const expectedOut = amounts[amounts.length - 1];
  const amountOutMin = (expectedOut * BigInt(10000 - slippageBps)) / 10000n;
  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200); // 20 min

  const hash = await wc.writeContract({
    address: MERCHANT_MOE_ROUTER,
    abi: ROUTER_ABI,
    functionName: "swapExactTokensForTokens",
    args: [amountIn, amountOutMin, [tokenIn, tokenOut], wc.account!.address, deadline],
    account: wc.account as Account,
    chain: wc.chain,
  });

  const receipt = await waitForReceiptWithRetry(hash);
  console.log(`[MantlePlugin] Swap complete. tx=${hash}`);

  return {
    txHash: hash,
    amountOut: expectedOut,
    chain: "mantle-sepolia",
    dex: "merchant-moe",
  };
}

/**
 * Get a DEX quote without executing.
 */
export async function mantleQuote(params: {
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
}): Promise<{ amountOut: bigint; dex: string }> {
  const { tokenIn, tokenOut, amountIn } = params;

  if (MERCHANT_MOE_ROUTER === "0x0000000000000000000000000000000000000000") {
    throw new Error(
      "[MantlePlugin] MERCHANT_MOE_ROUTER not set. Set env MERCHANT_MOE_ROUTER to query quotes."
    );
  }

  const amounts = (await publicClient.readContract({
    address: MERCHANT_MOE_ROUTER,
    abi: ROUTER_ABI,
    functionName: "getAmountsOut",
    args: [amountIn, [tokenIn, tokenOut]],
  })) as bigint[];

  return {
    amountOut: amounts[amounts.length - 1],
    dex: "merchant-moe",
  };
}

/**
 * Get MNT balance for a wallet.
 */
export async function getMntBalance(address: `0x${string}`): Promise<bigint> {
  return publicClient.getBalance({ address });
}

// ─── CLI entry point (byreal-compatible format) ───────────────────────────────

/**
 * Main skill dispatcher — mirrors the byreal-agent-skills CLI dispatch pattern.
 * Called as: skill("swap", { tokenIn, tokenOut, amountIn, slippageBps })
 */
export async function skill(
  skillName: string,
  params: Record<string, string>
): Promise<unknown> {
  switch (skillName) {
    case "catalog":
      return MANTLE_PLUGIN_CATALOG;

    case "swap":
      return mantleSwap({
        tokenIn: params.tokenIn as `0x${string}`,
        tokenOut: params.tokenOut as `0x${string}`,
        amountIn: BigInt(params.amountIn),
        slippageBps: params.slippageBps ? Number(params.slippageBps) : 50,
      });

    case "quote":
      return mantleQuote({
        tokenIn: params.tokenIn as `0x${string}`,
        tokenOut: params.tokenOut as `0x${string}`,
        amountIn: BigInt(params.amountIn),
      });

    case "balance":
      return getMntBalance(params.address as `0x${string}`);

    default:
      throw new Error(`[MantlePlugin] Unknown skill: ${skillName}. Available: swap, quote, balance, catalog`);
  }
}
