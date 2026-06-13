/**
 * Reputation oracle SDK
 *
 * getAgentScore(agentId) — one call that returns the composite [0, 1e18] score
 * combining ERC-8004 raw feedback and DecisionLog outcome history.
 *
 * Also exposes giveFeedback() for writing outcome feedback to the ERC-8004
 * Reputation Registry after a decision is scored.
 *
 * Attribution:
 *   Feedback aggregation pattern absorbed from murrlincoln/anet
 *   src/core/registry/reputation.ts and agent0lab/agent0-ts
 *   src/core/feedback-manager.ts (both MIT).
 */

import { type WalletClient, type Account } from "viem";
import { publicClient, walletClient } from "./client.js";
import { REPUTATION_ORACLE_ABI, REPUTATION_REGISTRY_ABI } from "./abis.js";
import { REPUTATION_REGISTRY, ERC8004_SCHEMA_ID } from "./config.js";

// ─── Oracle reads ─────────────────────────────────────────────────────────────

/**
 * Read the composite reputation score for an agent from the on-chain oracle.
 * Returns a BigInt in the range [0, 1e18].
 * Returns undefined if the oracle contract address is not configured.
 */
export async function getAgentScore(
  agentId: bigint,
  oracleAddress: `0x${string}`
): Promise<bigint> {
  const score = await publicClient.readContract({
    address: oracleAddress,
    abi: REPUTATION_ORACLE_ABI,
    functionName: "getAgentScore",
    args: [agentId],
  });
  return score;
}

/**
 * Read full score breakdown for the decision inspector / leaderboard.
 */
export async function getAgentScoreDetail(
  agentId: bigint,
  oracleAddress: `0x${string}`
): Promise<{
  rawFeedbackCount: bigint;
  rawFeedbackValue: bigint;
  scoredDecisions: bigint;
  meanDecisionScore: bigint;
  compositeScore: bigint;
}> {
  const [rawFeedbackCount, rawFeedbackValue, scoredDecisions, meanDecisionScore, compositeScore] =
    await publicClient.readContract({
      address: oracleAddress,
      abi: REPUTATION_ORACLE_ABI,
      functionName: "getAgentScoreDetail",
      args: [agentId],
    });

  return {
    rawFeedbackCount,
    rawFeedbackValue: rawFeedbackValue as unknown as bigint,
    scoredDecisions,
    meanDecisionScore: meanDecisionScore as unknown as bigint,
    compositeScore,
  };
}

// ─── Feedback writes ─────────────────────────────────────────────────────────

/**
 * Write an ERC-8004 feedback record for an agent to the Reputation Registry.
 *
 * value: normalised feedback in [-1e18, +1e18].  Positive = good, negative = bad.
 * tag1/tag2: categorisation bytes32 (e.g. keccak of "trade_quality").
 * ref: DecisionLog decisionId or tx hash cast to bytes32 for cross-referencing.
 */
export async function giveFeedback(params: {
  agentId: bigint;
  value: bigint; // int256 as bigint
  valueDecimals: number;
  tag1: `0x${string}`;
  tag2: `0x${string}`;
  ref: `0x${string}`;
  feedbackURI?: string;
  wc?: WalletClient;
}): Promise<`0x${string}`> {
  const {
    agentId,
    value,
    valueDecimals,
    tag1,
    tag2,
    ref,
    feedbackURI = "",
  } = params;
  const wc = params.wc ?? walletClient;

  const hash = await wc.writeContract({
    address: REPUTATION_REGISTRY,
    abi: REPUTATION_REGISTRY_ABI,
    functionName: "giveFeedback",
    args: [
      ERC8004_SCHEMA_ID,
      agentId,
      value,
      valueDecimals,
      tag1,
      tag2,
      ref,
      feedbackURI,
      "0x", // extraData
    ],
    account: wc.account as Account,
    chain: wc.chain,
  });

  console.log(`[Reputation] giveFeedback for agent ${agentId}, tx=${hash}`);
  return hash;
}

// ─── Helpers ──────────────────────────────────────────────────────────────────

/**
 * Pretty-print a score for logging (0–100 scale).
 */
export function formatScore(score: bigint): string {
  const pct = Number(score) / 1e16;
  return `${pct.toFixed(2)}%`;
}
