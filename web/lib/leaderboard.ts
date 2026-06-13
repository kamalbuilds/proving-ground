/**
 * Leaderboard data fetching.
 *
 * Reads all ERC-8004 AgentRegistered events from the Identity Registry,
 * then queries the ReputationOracle for each agent's composite score.
 * All getLogs calls are bounded from DEPLOY_BLOCK with getLogsWithRetry.
 *
 * This module runs on the server (API route / server component) only.
 */

import { publicClient } from "./viemClient";
import { getLogsWithRetry } from "./rpcRetry";
import {
  ERC8004_IDENTITY_REGISTRY,
  REPUTATION_ORACLE_ADDRESS,
  DEPLOY_BLOCK,
  MAX_LOG_PAGES,
} from "./contracts";
import { IDENTITY_REGISTRY_ABI, REPUTATION_ORACLE_ABI } from "./abis";
import { parseAbiItem } from "viem";

export interface AgentRow {
  agentId: bigint;
  owner: `0x${string}`;
  agentWallet: `0x${string}`;
  tokenURI: string;
  compositeScore: bigint;
  rawFeedbackCount: bigint;
  scoredDecisions: bigint;
  meanDecisionScore: bigint;
  rank: number;
}

/**
 * Fetch all registered agents from the Identity Registry and enrich with
 * reputation scores from the oracle.
 *
 * getLogs is bounded from DEPLOY_BLOCK and capped at MAX_LOG_PAGES pages
 * so it never triggers a full-chain scan in the browser context.
 */
export async function fetchLeaderboard(): Promise<AgentRow[]> {
  // The ERC-8004 IdentityRegistry emits Transfer(from=0, to=owner, tokenId)
  // when a new agent is registered (standard ERC-721 mint event).
  const transferEvent = parseAbiItem(
    "event Transfer(address indexed from, address indexed to, uint256 indexed tokenId)"
  );

  // When DEPLOY_BLOCK is not set, fall back to the last 10_000 blocks so the
  // leaderboard never triggers a full-chain scan in the browser.
  let fromBlock: bigint;
  if (DEPLOY_BLOCK > 0n) {
    fromBlock = DEPLOY_BLOCK;
  } else {
    const latest = await publicClient.getBlockNumber();
    fromBlock = latest > 10_000n ? latest - 10_000n : 1n;
  }

  const mintLogs = await getLogsWithRetry(
    publicClient,
    ERC8004_IDENTITY_REGISTRY,
    transferEvent,
    fromBlock,
    "latest",
    1_000n,
    MAX_LOG_PAGES
  );

  // Only keep mint events (from == address(0))
  const agentIds = mintLogs
    .filter((log) => {
      const from = log.args["from"];
      return (
        typeof from === "string" &&
        from.toLowerCase() === "0x0000000000000000000000000000000000000000"
      );
    })
    .map((log) => {
      const tokenId = log.args["tokenId"];
      return typeof tokenId === "bigint" ? tokenId : undefined;
    })
    .filter((id): id is bigint => id !== undefined);

  if (agentIds.length === 0) return [];

  const rows = await Promise.all(
    agentIds.map(async (agentId): Promise<AgentRow | null> => {
      try {
        const [owner, agentWallet, tokenURI, scoreDetail] = await Promise.all([
          publicClient.readContract({
            address: ERC8004_IDENTITY_REGISTRY,
            abi: IDENTITY_REGISTRY_ABI,
            functionName: "ownerOf",
            args: [agentId],
          }),
          publicClient.readContract({
            address: ERC8004_IDENTITY_REGISTRY,
            abi: IDENTITY_REGISTRY_ABI,
            functionName: "getAgentWallet",
            args: [agentId],
          }),
          publicClient.readContract({
            address: ERC8004_IDENTITY_REGISTRY,
            abi: IDENTITY_REGISTRY_ABI,
            functionName: "tokenURI",
            args: [agentId],
          }),
          publicClient.readContract({
            address: REPUTATION_ORACLE_ADDRESS,
            abi: REPUTATION_ORACLE_ABI,
            functionName: "getAgentScoreDetail",
            args: [agentId],
          }),
        ]);

        const [rawFeedbackCount, _rawFeedbackValue, scoredDecisions, meanDecisionScore, compositeScore] =
          scoreDetail;

        return {
          agentId,
          owner: owner as `0x${string}`,
          agentWallet: agentWallet as `0x${string}`,
          tokenURI: tokenURI as string,
          compositeScore,
          rawFeedbackCount,
          scoredDecisions,
          meanDecisionScore,
          rank: 0, // set after sort
        };
      } catch (err) {
        console.error(`[leaderboard] failed to load agent ${agentId}:`, err);
        return null;
      }
    })
  );

  const valid = rows.filter((r): r is AgentRow => r !== null);

  // Sort descending by composite score (0..1e18 scale from oracle).
  valid.sort((a, b) =>
    b.compositeScore > a.compositeScore ? 1 : b.compositeScore < a.compositeScore ? -1 : 0
  );
  valid.forEach((r, i) => { r.rank = i + 1; });

  return valid;
}

/** Fetch full score details for a single agent. Used by the inspector. */
export async function fetchAgentScore(agentId: bigint) {
  const [compositeScore, detail] = await Promise.all([
    publicClient.readContract({
      address: REPUTATION_ORACLE_ADDRESS,
      abi: REPUTATION_ORACLE_ABI,
      functionName: "getAgentScore",
      args: [agentId],
    }),
    publicClient.readContract({
      address: REPUTATION_ORACLE_ADDRESS,
      abi: REPUTATION_ORACLE_ABI,
      functionName: "getAgentScoreDetail",
      args: [agentId],
    }),
  ]);
  const [rawFeedbackCount, rawFeedbackValue, scoredDecisions, meanDecisionScore] = detail;
  return { compositeScore, rawFeedbackCount, rawFeedbackValue, scoredDecisions, meanDecisionScore };
}
