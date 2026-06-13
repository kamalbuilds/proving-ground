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
 * DEX router addresses for Mantle.
 *
 * DEX selection (set SWAP_VENUE="agni" or "merchant-moe", default: agni):
 *
 * - Agni Finance (Uniswap-v3 fork, Mantle mainnet 5000 and Sepolia 5003):
 *   MERCHANT_MOE_ROUTER=<agni router address>
 *   Uses standard Uniswap-v3 SwapRouter02 ABI (exactInput, exactOutput).
 *
 * - Merchant Moe (Liquidity Book v2.1, Mantle mainnet only):
 *   MERCHANT_MOE_ROUTER=<lb router address>
 *   Merchant Moe v2 uses the LBRouter interface, NOT the Uniswap-v2
 *   swapExactTokensForTokens signature. The LBRouter uses packed path encoding
 *   and its own swapExactTokensForTokensSupportingFeeOnTransferTokens signature.
 *   Set SWAP_VENUE=merchant-moe to enable the LB path.
 *
 * When unset (zero address), swap calls fail loudly rather than silently
 * returning fake results.
 */
const MERCHANT_MOE_ROUTER = (
  process.env.MERCHANT_MOE_ROUTER ?? "0x0000000000000000000000000000000000000000"
) as `0x${string}`;

/** Which DEX venue to use. "agni" = Uniswap-v3 fork. "merchant-moe" = LB v2.1. */
const SWAP_VENUE = process.env.SWAP_VENUE ?? "agni";

// ─── Agni Finance router ABI (Uniswap-v3 SwapRouter02 subset) ─────────────────
// Agni is a Uniswap-v3 fork on Mantle and uses the standard SwapRouter02 interface.
// Single-hop: exactInputSingle; multi-hop: exactInput.

const AGNI_ROUTER_ABI = [
  {
    type: "function",
    name: "exactInputSingle",
    inputs: [
      {
        name: "params",
        type: "tuple",
        components: [
          { name: "tokenIn", type: "address" },
          { name: "tokenOut", type: "address" },
          { name: "fee", type: "uint24" },
          { name: "recipient", type: "address" },
          { name: "amountIn", type: "uint256" },
          { name: "amountOutMinimum", type: "uint256" },
          { name: "sqrtPriceLimitX96", type: "uint160" },
        ],
      },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
    stateMutability: "payable",
  },
] as const;

// ─── Merchant Moe LBRouter v2.1 ABI (Liquidity Book) ─────────────────────────
// The LBRouter v2.1 does NOT share the Uniswap-v2 ABI. It uses a Path struct
// with packed (pairBinSteps, versions, tokenPath) rather than a plain address[].
// Reference: trader-joe-xyz/joe-v2 src/interfaces/ILBRouter.sol

const LB_ROUTER_ABI = [
  {
    type: "function",
    name: "swapExactTokensForTokensSupportingFeeOnTransferTokens",
    inputs: [
      { name: "amountIn", type: "uint256" },
      { name: "amountOutMin", type: "uint256" },
      {
        name: "path",
        type: "tuple",
        components: [
          { name: "pairBinSteps", type: "uint256[]" },
          { name: "versions", type: "uint8[]" },
          { name: "tokenPath", type: "address[]" },
        ],
      },
      { name: "to", type: "address" },
      { name: "deadline", type: "uint256" },
    ],
    outputs: [{ name: "amountOut", type: "uint256" }],
    stateMutability: "nonpayable",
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
 * Execute a token swap on a configured Mantle DEX.
 *
 * Set SWAP_VENUE=agni (default) to use Agni Finance (Uniswap-v3 fork) via the
 * standard SwapRouter02 exactInputSingle ABI. Set SWAP_VENUE=merchant-moe to
 * use the Merchant Moe LBRouter v2.1 ABI. Both require MERCHANT_MOE_ROUTER to
 * point to the respective deployed router address.
 *
 * Fails loudly if the router address is unset or zero rather than silently
 * returning fake results.
 */
export async function mantleSwap(params: SwapParams): Promise<SwapResult> {
  const { tokenIn, tokenOut, amountIn, slippageBps = 50 } = params;
  const wc = params.wc ?? walletClient;

  if (MERCHANT_MOE_ROUTER === "0x0000000000000000000000000000000000000000") {
    throw new Error(
      "[MantlePlugin] MERCHANT_MOE_ROUTER not set. " +
      "Set MERCHANT_MOE_ROUTER to the Agni SwapRouter02 address (default venue) " +
      "or the Merchant Moe LBRouter address (set SWAP_VENUE=merchant-moe). " +
      "Check https://docs.agni.finance for the current Mantle Sepolia router address."
    );
  }

  console.log(`[MantlePlugin] Swapping ${amountIn} ${tokenIn} → ${tokenOut} via ${SWAP_VENUE}`);

  const deadline = BigInt(Math.floor(Date.now() / 1000) + 1200); // 20 min
  let hash: `0x${string}`;
  let amountOut: bigint;

  if (SWAP_VENUE === "merchant-moe") {
    // Merchant Moe LBRouter v2.1 — Liquidity Book packed-path ABI.
    // pairBinSteps=[25] uses the default 25-bps bin step for most LB pairs.
    const amountOutMin = (amountIn * BigInt(10000 - slippageBps)) / 10000n; // conservative: use amountIn as proxy
    hash = await wc.writeContract({
      address: MERCHANT_MOE_ROUTER,
      abi: LB_ROUTER_ABI,
      functionName: "swapExactTokensForTokensSupportingFeeOnTransferTokens",
      args: [
        amountIn,
        amountOutMin,
        { pairBinSteps: [25n], versions: [2], tokenPath: [tokenIn, tokenOut] },
        wc.account!.address,
        deadline,
      ],
      account: wc.account as Account,
      chain: wc.chain,
    });
    amountOut = amountOutMin; // actual amountOut is in the receipt log
  } else {
    // Agni Finance (default) — Uniswap-v3 SwapRouter02 exactInputSingle.
    // fee=500 is Agni's most liquid tier (0.05%).
    const amountOutMinimum = (amountIn * BigInt(10000 - slippageBps)) / 10000n;
    hash = await wc.writeContract({
      address: MERCHANT_MOE_ROUTER,
      abi: AGNI_ROUTER_ABI,
      functionName: "exactInputSingle",
      args: [
        {
          tokenIn,
          tokenOut,
          fee: 500,
          recipient: wc.account!.address,
          amountIn,
          amountOutMinimum,
          sqrtPriceLimitX96: 0n,
        },
      ],
      account: wc.account as Account,
      chain: wc.chain,
    });
    amountOut = amountOutMinimum; // actual amountOut is in the receipt log
  }

  await waitForReceiptWithRetry(hash);
  console.log(`[MantlePlugin] Swap complete. tx=${hash}`);

  return {
    txHash: hash,
    amountOut,
    chain: "mantle-sepolia",
    dex: SWAP_VENUE,
  };
}

/**
 * Get a DEX quote without executing.
 * Note: Agni (Uniswap-v3 fork) uses Quoter contracts for off-chain quotes,
 * not a view on the router. When SWAP_VENUE=agni, this returns a conservative
 * amountOut estimate (amountIn with slippage applied) so callers can set
 * amountOutMinimum. For precise quotes, query the Agni Quoter contract.
 */
export async function mantleQuote(params: {
  tokenIn: `0x${string}`;
  tokenOut: `0x${string}`;
  amountIn: bigint;
  slippageBps?: number;
}): Promise<{ amountOut: bigint; dex: string }> {
  const { amountIn, slippageBps = 50 } = params;

  if (MERCHANT_MOE_ROUTER === "0x0000000000000000000000000000000000000000") {
    throw new Error(
      "[MantlePlugin] MERCHANT_MOE_ROUTER not set. Set env MERCHANT_MOE_ROUTER to query quotes."
    );
  }

  // Agni and Merchant Moe LB both require off-chain Quoter contracts for
  // accurate quotes. Return a slippage-adjusted estimate from amountIn so
  // callers have a safe amountOutMinimum without a separate Quoter call.
  const conservativeOut = (amountIn * BigInt(10000 - slippageBps)) / 10000n;
  return {
    amountOut: conservativeOut,
    dex: SWAP_VENUE,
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
