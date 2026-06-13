/**
 * Decision log data fetching for the inspector.
 *
 * Fetches DecisionCommitted / DecisionRevealed / DecisionScored events
 * for a given agent (or all agents) within bounded block range.
 *
 * All getLogs calls use getLogsWithRetry and are bounded from DEPLOY_BLOCK.
 */

import { parseAbiItem } from "viem";
import { publicClient } from "./viemClient";
import { getLogsWithRetry, type DecodedLogEntry } from "./rpcRetry";
import { DECISION_LOG_ADDRESS, DEPLOY_BLOCK, MAX_LOG_PAGES } from "./contracts";

export interface DecisionEvent {
  decisionId: bigint;
  agentId: bigint;
  type: "committed" | "revealed" | "scored";
  blockNumber: bigint;
  txHash: `0x${string}`;
  // committed fields
  commitHash?: `0x${string}`;
  mandateId?: `0x${string}`;
  // revealed fields
  decisionHash?: `0x${string}`;
  txRef?: `0x${string}`;
  // scored fields
  score?: bigint;
  decimals?: number;
  outcomeRef?: `0x${string}`;
}

// Typed ABI events for parseAbiItem usage
const COMMITTED_EVENT = parseAbiItem(
  "event DecisionCommitted(uint256 indexed decisionId, uint256 indexed agentId, bytes32 commitHash, bytes32 mandateId)"
);
const REVEALED_EVENT = parseAbiItem(
  "event DecisionRevealed(uint256 indexed decisionId, uint256 indexed agentId, bytes32 decisionHash, bytes32 txRef)"
);
const SCORED_EVENT = parseAbiItem(
  "event DecisionScored(uint256 indexed decisionId, uint256 indexed agentId, int128 score, uint8 decimals, bytes32 outcomeRef)"
);

/**
 * Compute a safe getLogs lower-bound.
 * When DEPLOY_BLOCK is set (> 0), use it.  When unset, fall back to
 * (latestBlock - 10_000) so the inspector never triggers a full-chain scan
 * in the browser while contracts are not yet deployed.
 */
async function safeFrom(): Promise<bigint> {
  if (DEPLOY_BLOCK > 0n) return DEPLOY_BLOCK;
  const latest = await publicClient.getBlockNumber();
  return latest > 10_000n ? latest - 10_000n : 1n;
}

function bigIntArg(args: Record<string, unknown>, key: string): bigint | undefined {
  const v = args[key];
  return typeof v === "bigint" ? v : undefined;
}

function hexArg(args: Record<string, unknown>, key: string): `0x${string}` | undefined {
  const v = args[key];
  return typeof v === "string" && v.startsWith("0x") ? (v as `0x${string}`) : undefined;
}

function numArg(args: Record<string, unknown>, key: string): number | undefined {
  const v = args[key];
  return typeof v === "number" ? v : typeof v === "bigint" ? Number(v) : undefined;
}

function filterByAgentId(logs: DecodedLogEntry[], agentId: bigint): DecodedLogEntry[] {
  return logs.filter((log) => {
    const aId = log.args["agentId"];
    return typeof aId === "bigint" && aId === agentId;
  });
}

function parseCommitted(logs: DecodedLogEntry[]): DecisionEvent[] {
  return logs.flatMap((log) => {
    const dId = bigIntArg(log.args, "decisionId");
    const aId = bigIntArg(log.args, "agentId");
    if (!dId || !aId) return [];
    return [{
      decisionId: dId,
      agentId: aId,
      type: "committed" as const,
      blockNumber: log.blockNumber,
      txHash: log.transactionHash,
      commitHash: hexArg(log.args, "commitHash"),
      mandateId: hexArg(log.args, "mandateId"),
    }];
  });
}

function parseRevealed(logs: DecodedLogEntry[]): DecisionEvent[] {
  return logs.flatMap((log) => {
    const dId = bigIntArg(log.args, "decisionId");
    const aId = bigIntArg(log.args, "agentId");
    if (!dId || !aId) return [];
    return [{
      decisionId: dId,
      agentId: aId,
      type: "revealed" as const,
      blockNumber: log.blockNumber,
      txHash: log.transactionHash,
      decisionHash: hexArg(log.args, "decisionHash"),
      txRef: hexArg(log.args, "txRef"),
    }];
  });
}

function parseScored(logs: DecodedLogEntry[]): DecisionEvent[] {
  return logs.flatMap((log) => {
    const dId = bigIntArg(log.args, "decisionId");
    const aId = bigIntArg(log.args, "agentId");
    if (!dId || !aId) return [];
    const rawScore = log.args["score"];
    return [{
      decisionId: dId,
      agentId: aId,
      type: "scored" as const,
      blockNumber: log.blockNumber,
      txHash: log.transactionHash,
      score: typeof rawScore === "bigint" ? rawScore : undefined,
      decimals: numArg(log.args, "decimals"),
      outcomeRef: hexArg(log.args, "outcomeRef"),
    }];
  });
}

function sortByBlockDesc(events: DecisionEvent[]): DecisionEvent[] {
  return [...events].sort((a, b) =>
    b.blockNumber > a.blockNumber ? 1 : b.blockNumber < a.blockNumber ? -1 : 0
  );
}

/** Fetch all decision events for a specific agent. */
export async function fetchAgentDecisionEvents(
  agentId: bigint
): Promise<DecisionEvent[]> {
  const from = await safeFrom();

  const [committed, revealed, scored] = await Promise.all([
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, COMMITTED_EVENT, from, "latest", 1_000n, MAX_LOG_PAGES),
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, REVEALED_EVENT, from, "latest", 1_000n, MAX_LOG_PAGES),
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, SCORED_EVENT, from, "latest", 1_000n, MAX_LOG_PAGES),
  ]);

  const events = [
    ...parseCommitted(filterByAgentId(committed, agentId)),
    ...parseRevealed(filterByAgentId(revealed, agentId)),
    ...parseScored(filterByAgentId(scored, agentId)),
  ];

  return sortByBlockDesc(events);
}

/** Fetch latest N decision events across ALL agents (for the live feed). */
export async function fetchRecentDecisionEvents(limit = 50): Promise<DecisionEvent[]> {
  const from = await safeFrom();

  const [committed, revealed, scored] = await Promise.all([
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, COMMITTED_EVENT, from, "latest", 1_000n, 10),
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, REVEALED_EVENT, from, "latest", 1_000n, 10),
    getLogsWithRetry(publicClient, DECISION_LOG_ADDRESS, SCORED_EVENT, from, "latest", 1_000n, 10),
  ]);

  const events = [
    ...parseCommitted(committed),
    ...parseRevealed(revealed),
    ...parseScored(scored),
  ];

  return sortByBlockDesc(events).slice(0, limit);
}
