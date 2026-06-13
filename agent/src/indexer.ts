/**
 * Reputation Oracle Indexer
 *
 * Scans Mantle Sepolia for all registered ERC-8004 agents and ranks them by
 * their composite reputation score from the ReputationOracle.
 *
 * Used by the leaderboard frontend and the demo narration ("we score every
 * other agent on Mantle, not just ours").
 *
 * getLogs is bounded from DEPLOY_BLOCK (never from genesis).
 * All receipt/getLogs calls go through the retry helper.
 */

import { publicClient, getBoundedLogs } from "./client.js";
import { IDENTITY_REGISTRY_ABI, REPUTATION_ORACLE_ABI } from "./abis.js";
import { IDENTITY_REGISTRY } from "./config.js";
import { getAgentScore, getAgentScoreDetail, formatScore } from "./reputation.js";

export interface AgentEntry {
  agentId: bigint;
  owner: string;
  agentURI: string;
  score: bigint;
  scoredDecisions?: bigint;
  rawFeedbackCount?: bigint;
}

/**
 * Fetch all registered ERC-8004 agents on Mantle Sepolia and rank them by score.
 *
 * @param oracleAddress  ReputationOracle contract address.
 * @param deployBlock    Block the Identity Registry was deployed at (bounded getLogs).
 * @returns Sorted list of agents (highest score first).
 */
export async function indexAgents(
  oracleAddress: `0x${string}`,
  deployBlock: bigint
): Promise<AgentEntry[]> {
  console.log("[Indexer] Scanning for registered ERC-8004 agents on Mantle Sepolia…");
  console.log(`  Identity Registry: ${IDENTITY_REGISTRY}`);
  console.log(`  Deploy block: ${deployBlock}`);

  // Scan Transfer events from 0x0 (mints = new agent registrations)
  // ERC-721 Transfer: from=0x0 means mint
  const logs = await getBoundedLogs({
    deployBlock,
    address: IDENTITY_REGISTRY,
    abi: IDENTITY_REGISTRY_ABI,
    eventName: "Transfer",
    maxPages: 10,
  });

  // Collect unique agentIds from Transfer events (topic[3] = tokenId)
  const agentIds = new Set<bigint>();
  for (const log of logs) {
    const raw = log as { topics?: string[] };
    if (raw.topics && raw.topics.length >= 4) {
      const from = raw.topics[1];
      // Only count mints (from = 0x000...0)
      if (from === "0x0000000000000000000000000000000000000000000000000000000000000000") {
        agentIds.add(BigInt(raw.topics[3]));
      }
    }
  }

  console.log(`[Indexer] Found ${agentIds.size} registered agents.`);

  const entries: AgentEntry[] = [];

  for (const agentId of agentIds) {
    try {
      // Read score from oracle
      const score = await getAgentScore(agentId, oracleAddress);

      // Try to get detailed breakdown (may fail if oracle has no data yet)
      let scoredDecisions: bigint | undefined;
      let rawFeedbackCount: bigint | undefined;

      try {
        const detail = await getAgentScoreDetail(agentId, oracleAddress);
        scoredDecisions = detail.scoredDecisions;
        rawFeedbackCount = detail.rawFeedbackCount;
      } catch {
        // Non-fatal: detail breakdown not always available
      }

      // Read agent URI
      let agentURI = "";
      try {
        agentURI = await publicClient.readContract({
          address: IDENTITY_REGISTRY,
          abi: IDENTITY_REGISTRY_ABI,
          functionName: "tokenURI",
          args: [agentId],
        }) as string;
      } catch {
        // Non-fatal
      }

      // Read owner
      let owner = "";
      try {
        owner = await publicClient.readContract({
          address: IDENTITY_REGISTRY,
          abi: IDENTITY_REGISTRY_ABI,
          functionName: "ownerOf",
          args: [agentId],
        }) as string;
      } catch {
        // Non-fatal
      }

      entries.push({ agentId, owner, agentURI, score, scoredDecisions, rawFeedbackCount });
    } catch (err: unknown) {
      console.error(`[Indexer] Error fetching agent ${agentId}:`, err);
    }
  }

  // Sort by score descending (highest = top of leaderboard)
  entries.sort((a, b) => (b.score > a.score ? 1 : b.score < a.score ? -1 : 0));

  return entries;
}

/**
 * Pretty-print the leaderboard to stdout.
 */
export function printLeaderboard(entries: AgentEntry[]): void {
  console.log("\n=== THE PROVING GROUND — Agent Leaderboard (Mantle Sepolia) ===\n");
  console.log(
    `${"Rank".padEnd(6)}${"AgentId".padEnd(12)}${"Score".padEnd(14)}${"Decisions".padEnd(12)}${"Owner".padEnd(44)}`
  );
  console.log("─".repeat(88));

  entries.forEach((e, i) => {
    console.log(
      `${String(i + 1).padEnd(6)}${String(e.agentId).padEnd(12)}${formatScore(e.score).padEnd(14)}${String(e.scoredDecisions ?? "–").padEnd(12)}${e.owner.padEnd(44)}`
    );
  });

  console.log("\n");
}
