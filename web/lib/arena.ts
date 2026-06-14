/**
 * Arena data layer (server-side).
 *
 * Reads the live ArenaChampion benchmark state from Mantle Sepolia:
 *   - leaderboard()    : roster ranked by arena reputation (desc)
 *   - grandChampion()  : rank-1 agent
 *   - getRound()       : the current replayable benchmark input series
 *   - getSubmission()  : each agent's on-chain risk-adjusted score
 *   - compositeStanding: oracle credit score blended with arena reputation
 *
 * ABI is declared `as const` so viem validates function names at compile time
 * (no loose `as Abi` casts, see project frontend rules).
 */

import { publicClient } from "./viemClient";
import { ARENA_CHAMPION_ADDRESS, ARENA_DEPLOYED } from "./contracts";

/**
 * Retry wrapper for Arena reads. The public Mantle Sepolia RPC rate-limits
 * bursts of parallel eth_call requests; reads are therefore issued sequentially
 * and each is retried on transient RPC failures (rate limit / indexer lag).
 * Never swallows the final error, it rethrows after the last attempt so the
 * caller surfaces a real message instead of an empty board.
 */
async function readWithRetry<T>(fn: () => Promise<T>, attempts = 4, delayMs = 800): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await fn();
    } catch (e) {
      lastErr = e;
      const msg = (e instanceof Error ? e.message : String(e)).toLowerCase();
      const transient =
        msg.includes("rpc request failed") ||
        msg.includes("rate limit") ||
        msg.includes("429") ||
        msg.includes("timeout") ||
        msg.includes("could not be found") ||
        msg.includes("missing trie node") ||
        msg.includes("fetch failed");
      if (!transient || i === attempts - 1) break;
      await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
    }
  }
  throw lastErr;
}

export const ARENA_ABI = [
  {
    type: "function",
    name: "leaderboard",
    inputs: [],
    outputs: [
      { name: "ids", type: "uint256[]" },
      { name: "reps", type: "uint256[]" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "grandChampion",
    inputs: [],
    outputs: [
      { name: "championId", type: "uint256" },
      { name: "championRep", type: "uint256" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "currentRoundId",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "challengeCounter",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getRound",
    inputs: [{ name: "roundId", type: "uint256" }],
    outputs: [
      { name: "id", type: "uint256" },
      { name: "inputReturns", type: "int256[]" },
      { name: "openBlock", type: "uint256" },
      { name: "open", type: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getSubmission",
    inputs: [
      { name: "roundId", type: "uint256" },
      { name: "agentId", type: "uint256" },
    ],
    outputs: [
      { name: "decisionId", type: "uint256" },
      { name: "riskAdjustedScore", type: "int256" },
      { name: "submitBlock", type: "uint256" },
      { name: "exists", type: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "compositeStanding",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "bondOf",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "bondThreshold",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "minArenaRepForBond",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
] as const;

export interface ArenaRanking {
  rank: number;
  agentId: string;
  arenaReputation: bigint; // WAD
  riskAdjustedScore: bigint | null; // signed WAD, current round (null if no submission)
  composite: bigint; // [0,1e18] oracle+arena blend
  bond: bigint; // wei
}

export interface ArenaState {
  deployed: boolean;
  arenaAddress: string;
  currentRoundId: bigint;
  challengeCount: bigint;
  bondThreshold: bigint;
  minArenaRepForBond: bigint;
  roundInputReturns: bigint[]; // the replayable benchmark series (basis points)
  roundOpen: boolean;
  championId: string | null;
  championRep: bigint | null;
  rankings: ArenaRanking[];
}

/**
 * Fetch the full live Arena state for the leaderboard page.
 * Reads are sequential-batched; the roster is small (a curated benchmark set),
 * so the number of reads is bounded.
 */
export async function fetchArenaState(): Promise<ArenaState> {
  if (!ARENA_DEPLOYED) {
    return {
      deployed: false,
      arenaAddress: ARENA_CHAMPION_ADDRESS,
      currentRoundId: 0n,
      challengeCount: 0n,
      bondThreshold: 0n,
      minArenaRepForBond: 0n,
      roundInputReturns: [],
      roundOpen: false,
      championId: null,
      championRep: null,
      rankings: [],
    };
  }

  const arena = { address: ARENA_CHAMPION_ADDRESS, abi: ARENA_ABI } as const;

  // Sequential reads (public RPC rate-limits parallel bursts), each retried.
  const roundId = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "currentRoundId" })
  );
  const challengeCount = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "challengeCounter" })
  );
  const bondThreshold = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "bondThreshold" })
  );
  const minRep = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "minArenaRepForBond" })
  );
  const champion = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "grandChampion" })
  );
  const board = await readWithRetry(() =>
    publicClient.readContract({ ...arena, functionName: "leaderboard" })
  );

  const [ids, reps] = board;

  // current round input series
  let roundInputReturns: bigint[] = [];
  let roundOpen = false;
  if (roundId > 0n) {
    const round = await readWithRetry(() =>
      publicClient.readContract({ ...arena, functionName: "getRound", args: [roundId] })
    );
    roundInputReturns = [...round[1]];
    roundOpen = round[3];
  }

  // per-agent enrichment: current-round submission score, composite, bond
  const rankings: ArenaRanking[] = [];
  for (let i = 0; i < ids.length; i++) {
    const agentId = ids[i];
    const submission =
      roundId > 0n
        ? await readWithRetry(() =>
            publicClient.readContract({ ...arena, functionName: "getSubmission", args: [roundId, agentId] })
          )
        : ([0n, 0n, 0n, false] as const);
    const composite = await readWithRetry(() =>
      publicClient.readContract({ ...arena, functionName: "compositeStanding", args: [agentId] })
    );
    const bond = await readWithRetry(() =>
      publicClient.readContract({ ...arena, functionName: "bondOf", args: [agentId] })
    );

    rankings.push({
      rank: i + 1,
      agentId: agentId.toString(),
      arenaReputation: reps[i],
      riskAdjustedScore: submission[3] ? submission[1] : null,
      composite,
      bond,
    });
  }

  return {
    deployed: true,
    arenaAddress: ARENA_CHAMPION_ADDRESS,
    currentRoundId: roundId,
    challengeCount,
    bondThreshold,
    minArenaRepForBond: minRep,
    roundInputReturns,
    roundOpen,
    championId: champion[0] > 0n ? champion[0].toString() : null,
    championRep: champion[0] > 0n ? champion[1] : null,
    rankings,
  };
}

/** Format a WAD reputation value (1e18 = 1.00) as a multiplier string. */
export function formatRep(wad: bigint): string {
  return (Number(wad) / 1e18).toFixed(4);
}

/** Format a signed WAD risk-adjusted score, e.g. +0.6237 / -0.6000. */
export function formatRiskScore(wad: bigint | null): string {
  if (wad === null) return "-";
  const v = Number(wad) / 1e18;
  return v >= 0 ? `+${v.toFixed(4)}` : v.toFixed(4);
}

/** Format basis points as a percent, e.g. 120 -> "+1.20%". */
export function formatBps(bps: bigint): string {
  const v = Number(bps) / 100;
  return v >= 0 ? `+${v.toFixed(2)}%` : `${v.toFixed(2)}%`;
}
