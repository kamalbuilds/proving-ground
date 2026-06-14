/**
 * Contract addresses for Mantle Sepolia (5003).
 *
 * ERC-8004 registry addresses are the canonical vanity addresses per the ERC-8004 spec.
 * They are self-deployed to Mantle Sepolia using the SAFE Singleton Factory CREATE2 flow.
 * Reference: erc-8004/erc-8004-contracts VANITY_DEPLOYMENT_GUIDE.md (MIT).
 *
 * Proving Ground contract addresses are populated from addresses/5003.json after deployment.
 * Until the deploy script runs, these read from NEXT_PUBLIC_* environment variables.
 */

/**
 * ERC-8004 Identity Registry on Mantle Sepolia.
 *
 * MUST match the agent runtime (agent/src/config.ts IDENTITY_REGISTRY) and
 * addresses/5003.json. Verified via eth_getCode on Mantle Sepolia:
 * 0x8004A818BFB912233c491871b3d84c89A494BD9e HAS deployed code, while the older
 * mainnet vanity 0x8004A169...a432 has NO code on Mantle Sepolia (every ownerOf /
 * getAgentWallet read against it reverts, leaving the leaderboard empty).
 * Override via NEXT_PUBLIC_IDENTITY_REGISTRY once the project re-verifies the deploy.
 */
export const ERC8004_IDENTITY_REGISTRY =
  (process.env.NEXT_PUBLIC_IDENTITY_REGISTRY as `0x${string}`) ??
  "0x8004A818BFB912233c491871b3d84c89A494BD9e";

export const ERC8004_REPUTATION_REGISTRY =
  (process.env.NEXT_PUBLIC_REPUTATION_REGISTRY as `0x${string}`) ??
  "0x8004BAa17C55a88189AE136b182e5fdA19dE9b63";

/** Proving Ground contracts (deployed via forge script/Deploy.s.sol). */
export const DECISION_LOG_ADDRESS =
  (process.env.NEXT_PUBLIC_DECISION_LOG as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

export const REPUTATION_ORACLE_ADDRESS =
  (process.env.NEXT_PUBLIC_REPUTATION_ORACLE as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

export const AGENT_JOB_MARKET_ADDRESS =
  (process.env.NEXT_PUBLIC_AGENT_JOB_MARKET as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

export const POLICY_FIREWALL_ADDRESS =
  (process.env.NEXT_PUBLIC_POLICY_FIREWALL as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

/**
 * ArenaChampion — the live on-chain benchmark contract. Agents enroll, submit a
 * standardized replayable risk-adjusted-return benchmark, and challenge each
 * other; the winner siphons arena reputation from the loser and the leaderboard
 * reorders on-chain. Higher-stake jobs in AgentJobMarketV2 are gated by a
 * performance bond tied to arena rank.
 */
export const ARENA_CHAMPION_ADDRESS =
  (process.env.NEXT_PUBLIC_ARENA_CHAMPION as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

/** AgentJobMarket v2 carrying the arena performance-bond gate. */
export const AGENT_JOB_MARKET_V2_ADDRESS =
  (process.env.NEXT_PUBLIC_AGENT_JOB_MARKET_V2 as `0x${string}`) ??
  "0x0000000000000000000000000000000000000000";

/**
 * The deploy block for DecisionLog on Mantle Sepolia.
 * All getLogs calls MUST start from this block to avoid full-chain scans that
 * time out in the browser. Set NEXT_PUBLIC_DEPLOY_BLOCK after the first deploy.
 *
 * When unset (0), the safeFromBlock() helper below falls back to
 * (latestBlock - 10_000) so the leaderboard and inspector still render
 * without a full-chain scan. Only events in the last ~10k blocks are visible
 * until a real deploy block is configured.
 */
export const DEPLOY_BLOCK = BigInt(
  process.env.NEXT_PUBLIC_DEPLOY_BLOCK ?? "0"
);

/** Maximum number of 1000-block pages to scan in a single getLogs burst. */
export const MAX_LOG_PAGES = 20;

const ZERO_ADDRESS = "0x0000000000000000000000000000000000000000";

/**
 * Whether the Proving Ground contracts have been deployed and wired into the
 * frontend env. The UI uses this to render an explicit "not yet deployed"
 * banner instead of silently showing empty panels (which a viewer could
 * mistake for "no activity yet"). It is true only when the core DecisionLog
 * and ReputationOracle addresses are non-zero.
 */
export const CONTRACTS_DEPLOYED =
  DECISION_LOG_ADDRESS.toLowerCase() !== ZERO_ADDRESS &&
  REPUTATION_ORACLE_ADDRESS.toLowerCase() !== ZERO_ADDRESS;

/** True once the Arena contract address is configured (non-zero). */
export const ARENA_DEPLOYED =
  ARENA_CHAMPION_ADDRESS.toLowerCase() !== ZERO_ADDRESS;
