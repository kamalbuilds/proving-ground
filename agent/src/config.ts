import { config } from "dotenv";
import { defineChain } from "viem";

config();

// ─── Helpers ────────────────────────────────────────────────────────────────

function requireEnv(key: string): string {
  const v = process.env[key];
  if (!v) throw new Error(`Missing required env var: ${key}`);
  return v;
}

function optionalEnv(key: string): string {
  return process.env[key] ?? "";
}

// ─── Chain ──────────────────────────────────────────────────────────────────

export const mantleSepolia = defineChain({
  id: 5003,
  name: "Mantle Sepolia",
  nativeCurrency: { name: "Mantle", symbol: "MNT", decimals: 18 },
  rpcUrls: {
    default: { http: [process.env.MANTLE_RPC ?? "https://rpc.sepolia.mantle.xyz"] },
  },
  blockExplorers: {
    default: {
      name: "Mantle Sepolia Explorer",
      url: "https://explorer.sepolia.mantle.xyz",
    },
  },
});

export const mantleMainnet = defineChain({
  id: 5000,
  name: "Mantle",
  nativeCurrency: { name: "Mantle", symbol: "MNT", decimals: 18 },
  rpcUrls: {
    default: { http: ["https://rpc.mantle.xyz"] },
  },
  blockExplorers: {
    default: {
      name: "Mantle Explorer",
      url: "https://explorer.mantle.xyz",
    },
  },
});

// ─── Wallet keys ─────────────────────────────────────────────────────────────

/**
 * AGENT_PRIVATE_KEY – the operational agentWallet key used for EIP-712 signing
 * and on-chain transactions. Must be hex-prefixed (0x...).
 */
export const AGENT_PRIVATE_KEY = requireEnv("AGENT_PRIVATE_KEY") as `0x${string}`;

/**
 * AGENT_B_PRIVATE_KEY – second agent key for the demo negotiation loop.
 * If absent the demo skips the full ACP loop.
 */
export const AGENT_B_PRIVATE_KEY = (optionalEnv("AGENT_B_PRIVATE_KEY") || undefined) as
  | `0x${string}`
  | undefined;

// ─── OpenRouter ───────────────────────────────────────────────────────────────

export const OPENROUTER_API_KEY = requireEnv("OPENROUTER_API_KEY");
export const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";
export const DEFAULT_MODEL = process.env.OPENROUTER_MODEL ?? "meta-llama/llama-3.3-70b-instruct:free";

// ─── ERC-8004 registries ─────────────────────────────────────────────────────

/**
 * Canonical Mantle Sepolia vanity addresses (self-deployed via SAFE Singleton
 * Factory CREATE2 flow as described in erc-8004/erc-8004-contracts VANITY_DEPLOYMENT_GUIDE.md).
 * Override via env to use a fresh testnet deploy if the vanity flow has not run yet.
 */
export const IDENTITY_REGISTRY = (
  process.env.IDENTITY_REGISTRY ?? "0x8004A818BFB912233c491871b3d84c89A494BD9e"
) as `0x${string}`;

export const REPUTATION_REGISTRY = (
  process.env.REPUTATION_REGISTRY ?? "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63"
) as `0x${string}`;

// ─── Project contracts (set after forge deploy) ───────────────────────────────

export const DECISION_LOG = (optionalEnv("DECISION_LOG") || undefined) as
  | `0x${string}`
  | undefined;

export const JOB_MARKET = (optionalEnv("JOB_MARKET") || undefined) as
  | `0x${string}`
  | undefined;

export const REPUTATION_ORACLE = (optionalEnv("REPUTATION_ORACLE") || undefined) as
  | `0x${string}`
  | undefined;

export const POLICY_FIREWALL = (optionalEnv("POLICY_FIREWALL") || undefined) as
  | `0x${string}`
  | undefined;

// ─── Agent registration IDs (set after on-chain register()) ──────────────────

export const AGENT_A_ID = process.env.AGENT_A_ID ? BigInt(process.env.AGENT_A_ID) : undefined;
export const AGENT_B_ID = process.env.AGENT_B_ID ? BigInt(process.env.AGENT_B_ID) : undefined;

// ─── Optional integrations ───────────────────────────────────────────────────

export const XMTP_ENV = (process.env.XMTP_ENV as "dev" | "production" | undefined) ?? "dev";

/**
 * When true, the ACP negotiation phase exchanges the terms document over XMTP
 * (both agents must be reachable on the XMTP network) before committing its hash
 * on-chain. When false, the same canonical terms document is committed directly
 * without the live message exchange.
 */
export const XMTP_ENABLED = process.env.XMTP_ENABLED === "true";
export const ALLORA_API_KEY = optionalEnv("ALLORA_API_KEY");
export const ALLORA_BASE_URL =
  process.env.ALLORA_BASE_URL ?? "https://api.allora.network/v2";

export const BYREAL_API_KEY = optionalEnv("BYREAL_API_KEY");

// ─── DEX swap config (Merchant Moe / Agni on Mantle) ──────────────────────────

/**
 * When SWAP_TOKEN_IN, SWAP_TOKEN_OUT and MERCHANT_MOE_ROUTER are all set, the
 * Trader executes a real on-chain DEX swap and uses the swap tx hash as the
 * decision's executionTxRef. When unset, the loop runs without a live trade and
 * the executionTxRef is derived from the on-chain commit (clearly logged, never
 * presented as a swap that did not happen).
 */
export const SWAP_TOKEN_IN = (optionalEnv("SWAP_TOKEN_IN") || undefined) as
  | `0x${string}`
  | undefined;
export const SWAP_TOKEN_OUT = (optionalEnv("SWAP_TOKEN_OUT") || undefined) as
  | `0x${string}`
  | undefined;
export const SWAP_AMOUNT_IN = process.env.SWAP_AMOUNT_IN
  ? BigInt(process.env.SWAP_AMOUNT_IN)
  : undefined;
export const MERCHANT_MOE_ROUTER = (optionalEnv("MERCHANT_MOE_ROUTER") || undefined) as
  | `0x${string}`
  | undefined;

// ─── Demo schema for ERC-8004 feedback writes ─────────────────────────────────

export const ERC8004_SCHEMA_ID = `eip155:${mantleSepolia.id}:${IDENTITY_REGISTRY}`;
