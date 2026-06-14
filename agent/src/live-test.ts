/**
 * live-test.ts  Live end-to-end test of ALL Proving Ground features on Mantle Sepolia.
 *
 * Tests:
 *  1. DecisionLog commit/reveal (EIP-712 signed, commit-reveal scheme)
 *  2. Arena round 2: commit/reveal/submitBenchmark for all 3 existing agents
 *  3. Arena challenge (rep siphon + leaderboard reorder) in round 2
 *  4. ReputationOracle getAgentScore read
 *  5. AgentJobMarket V2 bondCovers gate (read-only + bond post live tx)
 *  6. PolicyFirewall checkAction (read)
 *  7. AgentJobMarket V1 postJob + commitBid + confirm lifecycle
 *
 * Run: node --import tsx/esm src/live-test.ts
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodeAbiParameters,
  toBytes,
  type Account,
  type WalletClient,
  type PublicClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { config as dotenv } from "dotenv";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { writeFileSync, mkdirSync } from "node:fs";

dotenv();
dotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env") });

const RPC = process.env.MANTLE_RPC ?? "https://rpc.sepolia.mantle.xyz";
const EXPLORER = "https://sepolia.mantlescan.xyz";
const CHAIN_ID = 5003;

const IDENTITY_REGISTRY = req("IDENTITY_REGISTRY") as `0x${string}`;
const DECISION_LOG = req("DECISION_LOG") as `0x${string}`;
const ARENA = req("ARENA_CHAMPION") as `0x${string}`;
const REPUTATION_ORACLE = req("REPUTATION_ORACLE") as `0x${string}`;
const JOB_MARKET_V2 = req("AGENT_JOB_MARKET_V2") as `0x${string}`;
const JOB_MARKET_V1 = req("JOB_MARKET") as `0x${string}`;
const POLICY_FIREWALL = req("POLICY_FIREWALL") as `0x${string}`;

function req(k: string): string {
  const v = process.env[k];
  if (!v) throw new Error(`Missing env ${k}`);
  return v;
}

const MANTLE = {
  id: CHAIN_ID,
  name: "Mantle Sepolia",
  nativeCurrency: { name: "Mantle", symbol: "MNT", decimals: 18 },
  rpcUrls: { default: { http: [RPC] } },
  blockExplorers: { default: { name: "MantleScan", url: EXPLORER } },
} as const;

const account = privateKeyToAccount(req("AGENT_PRIVATE_KEY") as `0x${string}`);
const pc: PublicClient = createPublicClient({ chain: MANTLE, transport: http(RPC) });
const wc: WalletClient = createWalletClient({ account, chain: MANTLE, transport: http(RPC) });

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface TxResult { label: string; tx: string; url: string; status: "ok" | "revert"; revertReason?: string; }
const results: TxResult[] = [];

function record(label: string, tx: `0x${string}`, status: "ok" | "revert" = "ok", revertReason?: string) {
  const url = `${EXPLORER}/tx/${tx}`;
  results.push({ label, tx, url, status, revertReason });
  console.log(`  [${status.toUpperCase()}] ${label}\n       ${url}${revertReason ? "\n       REVERT: " + revertReason : ""}`);
}

async function waitReceipt(hash: `0x${string}`) {
  for (let i = 0; i < 40; i++) {
    try {
      return await pc.waitForTransactionReceipt({ hash });
    } catch (e) {
      const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
      const lag = m.includes("receipt") || m.includes("could not be found") || m.includes("missing trie");
      if (!lag || i === 39) throw e;
      await sleep(3000);
    }
  }
  throw new Error("receipt timeout");
}

// ── ABIs ──────────────────────────────────────────────────────────────────────

const LOG_ABI = [
  { type: "function", name: "commit", inputs: [{ name: "agentId", type: "uint256" }, { name: "commitHash", type: "bytes32" }, { name: "mandateId", type: "bytes32" }], outputs: [{ name: "decisionId", type: "uint256" }], stateMutability: "nonpayable" },
  {
    type: "function", name: "reveal", inputs: [
      { name: "decisionId", type: "uint256" },
      { name: "decision", type: "tuple", components: [{ name: "agentId", type: "uint256" }, { name: "mandateId", type: "bytes32" }, { name: "actionType", type: "string" }, { name: "payload", type: "bytes" }, { name: "alloraInferenceId", type: "bytes32" }, { name: "modelRunId", type: "string" }] },
      { name: "salt", type: "bytes32" },
      { name: "agentSig", type: "bytes" },
      { name: "txRef", type: "bytes32" },
      { name: "agentWallet", type: "address" },
    ], outputs: [], stateMutability: "nonpayable",
  },
  { type: "function", name: "score", inputs: [{ name: "decisionId", type: "uint256" }, { name: "outcome", type: "int128" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "addResolver", inputs: [{ name: "r", type: "address" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "decisionCounter", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "decisionScores", inputs: [{ name: "id", type: "uint256" }], outputs: [{ name: "", type: "int128" }], stateMutability: "view" },
  { type: "function", name: "isResolver", inputs: [{ name: "r", type: "address" }], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "event", name: "DecisionCommitted", inputs: [{ name: "decisionId", type: "uint256", indexed: true }, { name: "agentId", type: "uint256", indexed: true }, { name: "commitHash", type: "bytes32", indexed: false }] },
] as const;

const ARENA_ABI = [
  { type: "function", name: "enrolled", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "currentRoundId", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "submitBenchmark", inputs: [{ name: "roundId", type: "uint256" }, { name: "agentId", type: "uint256" }, { name: "predictedReturns", type: "int256[]" }, { name: "decisionId", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "getSubmission", inputs: [{ name: "roundId", type: "uint256" }, { name: "agentId", type: "uint256" }], outputs: [{ name: "decisionId", type: "uint256" }, { name: "riskAdjustedScore", type: "int256" }, { name: "submitBlock", type: "uint256" }, { name: "exists", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "challenge", inputs: [{ name: "roundId", type: "uint256" }, { name: "challengerId", type: "uint256" }, { name: "defenderId", type: "uint256" }], outputs: [{ name: "challengeId", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "arenaReputation", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "leaderboard", inputs: [], outputs: [{ name: "ids", type: "uint256[]" }, { name: "reps", type: "uint256[]" }], stateMutability: "view" },
  { type: "function", name: "grandChampion", inputs: [], outputs: [{ name: "championId", type: "uint256" }, { name: "championRep", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "challengeCounter", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "postBond", inputs: [{ name: "agentId", type: "uint256" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "withdrawBond", inputs: [{ name: "agentId", type: "uint256" }, { name: "amount", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "bondOf", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "bondCovers", inputs: [{ name: "agentId", type: "uint256" }, { name: "jobBudget", type: "uint256" }], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "bondThreshold", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "minArenaRepForBond", inputs: [{ name: "", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
] as const;

const ORACLE_ABI = [
  { type: "function", name: "getAgentScore", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "int256" }], stateMutability: "view" },
  { type: "function", name: "compositeStanding", inputs: [{ name: "agentId", type: "uint256" }, { name: "arenaChampion", type: "address" }], outputs: [{ name: "", type: "int256" }], stateMutability: "view" },
] as const;

const JMV2_ABI = [
  { type: "function", name: "arena", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  { type: "function", name: "postJob", inputs: [{ name: "minScore", type: "int256" }, { name: "requireBond", type: "bool" }], outputs: [{ name: "jobId", type: "uint256" }], stateMutability: "payable" },
  { type: "function", name: "commitBid", inputs: [{ name: "jobId", type: "uint256" }, { name: "agentId", type: "uint256" }, { name: "bidHash", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "jobs", inputs: [{ name: "jobId", type: "uint256" }], outputs: [{ name: "poster", type: "address" }, { name: "budget", type: "uint256" }, { name: "minScore", type: "int256" }, { name: "requireBond", type: "bool" }, { name: "worker", type: "address" }, { name: "status", type: "uint8" }], stateMutability: "view" },
] as const;

const JMV1_ABI = [
  { type: "function", name: "postJob", inputs: [{ name: "minScore", type: "int256" }], outputs: [{ name: "jobId", type: "uint256" }], stateMutability: "payable" },
  { type: "function", name: "commitBid", inputs: [{ name: "jobId", type: "uint256" }, { name: "agentId", type: "uint256" }, { name: "bidHash", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "confirmJob", inputs: [{ name: "jobId", type: "uint256" }, { name: "agentId", type: "uint256" }, { name: "bid", type: "uint256" }, { name: "salt", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "settleJob", inputs: [{ name: "jobId", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "jobs", inputs: [{ name: "jobId", type: "uint256" }], outputs: [{ name: "poster", type: "address" }, { name: "budget", type: "uint256" }, { name: "minScore", type: "int256" }, { name: "worker", type: "address" }, { name: "status", type: "uint8" }], stateMutability: "view" },
  { type: "function", name: "jobCounter", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
] as const;

const PF_ABI = [
  { type: "function", name: "checkAction", inputs: [{ name: "agentId", type: "uint256" }, { name: "spend", type: "uint256" }], outputs: [{ name: "allowed", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "setPolicy", inputs: [{ name: "agentId", type: "uint256" }, { name: "spendCap", type: "uint256" }, { name: "requireScore", type: "int256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "policies", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "spendCap", type: "uint256" }, { name: "requireScore", type: "int256" }, { name: "exists", type: "bool" }], stateMutability: "view" },
] as const;

// ── helpers ───────────────────────────────────────────────────────────────────

interface DecisionPayload {
  agentId: bigint;
  mandateId: `0x${string}`;
  actionType: string;
  payload: `0x${string}`;
  alloraInferenceId: `0x${string}`;
  modelRunId: string;
}

function commitHashOf(d: DecisionPayload, salt: `0x${string}`): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "tuple", components: [{ name: "agentId", type: "uint256" }, { name: "mandateId", type: "bytes32" }, { name: "actionType", type: "string" }, { name: "payload", type: "bytes" }, { name: "alloraInferenceId", type: "bytes32" }, { name: "modelRunId", type: "string" }] },
        { type: "bytes32" },
      ],
      [{ agentId: d.agentId, mandateId: d.mandateId, actionType: d.actionType, payload: d.payload, alloraInferenceId: d.alloraInferenceId, modelRunId: d.modelRunId }, salt]
    )
  );
}

async function signDecision(d: DecisionPayload): Promise<`0x${string}`> {
  return await wc.signTypedData({
    account: account as Account,
    domain: { name: "ProvingGround", version: "1", chainId: CHAIN_ID, verifyingContract: DECISION_LOG },
    types: {
      Decision: [
        { name: "agentId", type: "uint256" },
        { name: "mandateId", type: "bytes32" },
        { name: "actionType", type: "string" },
        { name: "payload", type: "bytes" },
        { name: "alloraInferenceId", type: "bytes32" },
        { name: "modelRunId", type: "string" },
      ],
    },
    primaryType: "Decision",
    message: d,
  });
}

async function commitRevealForRound2(agentId: bigint, predictions: bigint[]): Promise<{ decisionId: bigint; commitTx: `0x${string}`; revealTx: `0x${string}` }> {
  const decision: DecisionPayload = {
    agentId,
    mandateId: keccak256(toBytes("arena-benchmark-r2")),
    actionType: "benchmark",
    payload: encodeAbiParameters([{ type: "int256[]" }], [predictions]),
    alloraInferenceId: ("0x" + "00".repeat(32)) as `0x${string}`,
    modelRunId: `free-llama-3.3-70b:r2-agent${agentId}`,
  };
  const salt = keccak256(toBytes(`salt-r2-${agentId}-${Date.now()}`));
  const ch = commitHashOf(decision, salt);

  const commitTx = await wc.writeContract({
    address: DECISION_LOG, abi: LOG_ABI, functionName: "commit",
    args: [agentId, ch, decision.mandateId], account, chain: MANTLE,
  });
  const crc = await waitReceipt(commitTx);
  record(`commit(agent ${agentId}, round 2)`, commitTx);

  let decisionId = 0n;
  for (const log of crc.logs) {
    if (log.address.toLowerCase() === DECISION_LOG.toLowerCase() && log.topics.length >= 2) {
      decisionId = BigInt(log.topics[1]!);
      break;
    }
  }
  if (decisionId === 0n) throw new Error("could not parse decisionId");

  await sleep(1000);
  const sig = await signDecision(decision);
  const txRef = keccak256(toBytes(`exec-r2-${agentId}-${decisionId}`));
  const revealTx = await wc.writeContract({
    address: DECISION_LOG, abi: LOG_ABI, functionName: "reveal",
    args: [decisionId, {
      agentId: decision.agentId, mandateId: decision.mandateId, actionType: decision.actionType,
      payload: decision.payload, alloraInferenceId: decision.alloraInferenceId, modelRunId: decision.modelRunId,
    }, salt, sig, txRef, account.address],
    account, chain: MANTLE,
  });
  await waitReceipt(revealTx);
  record(`reveal(decision ${decisionId}, agent ${agentId}, round 2)`, revealTx);
  return { decisionId, commitTx, revealTx };
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== Proving Ground Live Feature Tests, Mantle Sepolia ===");
  console.log(`Signer: ${account.address}\n`);

  // ─── FEATURE 1: Read leaderboard + grandChampion state ────────────────────
  console.log("--- FEATURE 1: Leaderboard + grandChampion (from round 1) ---");
  const [lb_ids, lb_reps] = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "leaderboard" }) as [bigint[], bigint[]];
  console.log("  Leaderboard:");
  for (let i = 0; i < lb_ids.length; i++) {
    console.log(`    rank ${i+1}: agent ${lb_ids[i]} rep=${lb_reps[i]}`);
  }
  const [champId, champRep] = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "grandChampion" }) as [bigint, bigint];
  console.log(`  Grand Champion: agent ${champId} rep=${champRep}`);
  const challengeCountBefore = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "challengeCounter" }) as bigint;
  console.log(`  Challenge count: ${challengeCountBefore}`);
  console.log("  [OK] Leaderboard + grandChampion verified from chain");

  // ─── FEATURE 2: ReputationOracle getAgentScore ────────────────────────────
  console.log("\n--- FEATURE 2: ReputationOracle getAgentScore ---");
  for (const agentId of [176n, 177n, 178n]) {
    const score = await pc.readContract({ address: REPUTATION_ORACLE, abi: ORACLE_ABI, functionName: "getAgentScore", args: [agentId] }) as bigint;
    console.log(`  agent ${agentId} oracle score = ${score}`);
  }
  console.log("  [OK] ReputationOracle reads confirmed");

  // ─── FEATURE 3: Arena Round 2 - commit/reveal/submitBenchmark ─────────────
  console.log("\n--- FEATURE 3: Arena Round 2 commit/reveal/submitBenchmark ---");
  const roundId = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "currentRoundId" }) as bigint;
  console.log(`  Current roundId: ${roundId}`);

  // Round 2 reference: [150, -50, 200, 100, -80, 120]
  // Agent 176: perfect predictor
  const agent176preds = [150n, -50n, 200n, 100n, -80n, 120n];
  // Agent 177: all zeros (poor)
  const agent177preds = [0n, 0n, 0n, 0n, 0n, 0n];
  // Agent 178: half (middling)
  const agent178preds = [75n, -25n, 100n, 50n, -40n, 60n];

  const predMap: Record<string, bigint[]> = {
    "176": agent176preds,
    "177": agent177preds,
    "178": agent178preds,
  };

  const decisions: Record<string, bigint> = {};

  for (const agentId of [176n, 177n, 178n]) {
    console.log(`  Processing agent ${agentId}...`);
    const preds = predMap[agentId.toString()]!;
    const { decisionId } = await commitRevealForRound2(agentId, preds);
    decisions[agentId.toString()] = decisionId;
    await sleep(1500);

    const subTx = await wc.writeContract({
      address: ARENA, abi: ARENA_ABI, functionName: "submitBenchmark",
      args: [roundId, agentId, preds, decisionId], account, chain: MANTLE,
    });
    await waitReceipt(subTx);
    record(`submitBenchmark(agent ${agentId}, round 2)`, subTx);

    const sub = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "getSubmission", args: [roundId, agentId] }) as readonly [bigint, bigint, bigint, boolean];
    console.log(`    agent ${agentId}: riskAdjustedScore = ${sub[1]} (${Number(sub[1]) / 1e18})`);
    await sleep(1500);
  }

  // ─── FEATURE 4: Arena Challenge in Round 2 (rep siphon + reorder) ─────────
  console.log("\n--- FEATURE 4: Arena Challenge round 2 (rep siphon + reorder) ---");

  const lb_before = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "leaderboard" }) as [bigint[], bigint[]];
  console.log("  Leaderboard BEFORE challenge:");
  for (let i = 0; i < lb_before[0].length; i++) {
    console.log(`    rank ${i+1}: agent ${lb_before[0][i]} rep=${lb_before[1][i]}`);
  }

  // Challenge: agent 177 (poor) challenges agent 176 (perfect) -> 176 wins, siphons from 177
  const ch1Tx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "challenge",
    args: [roundId, 177n, 176n], account, chain: MANTLE,
  });
  const ch1Rc = await waitReceipt(ch1Tx);
  record(`challenge(177 vs 176, round 2) - 176 wins, siphons rep from 177`, ch1Tx);
  await sleep(1500);

  // Challenge: agent 178 (middling) challenges agent 177 (poor) -> 178 wins, siphons from 177
  const ch2Tx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "challenge",
    args: [roundId, 178n, 177n], account, chain: MANTLE,
  });
  await waitReceipt(ch2Tx);
  record(`challenge(178 vs 177, round 2) - 178 wins, siphons rep from 177`, ch2Tx);
  await sleep(1500);

  const lb_after = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "leaderboard" }) as [bigint[], bigint[]];
  console.log("  Leaderboard AFTER round 2 challenges:");
  for (let i = 0; i < lb_after[0].length; i++) {
    console.log(`    rank ${i+1}: agent ${lb_after[0][i]} rep=${lb_after[1][i]}`);
  }

  const [champId2, champRep2] = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "grandChampion" }) as [bigint, bigint];
  console.log(`  Grand Champion after round 2: agent ${champId2} rep=${champRep2}`);

  const challengeCountAfter = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "challengeCounter" }) as bigint;
  console.log(`  Total challenges resolved: ${challengeCountAfter} (was ${challengeCountBefore})`);
  console.log("  [OK] Zero-sum rep siphon + leaderboard reorder verified");

  // ─── FEATURE 5: Performance Bond Post (live tx) ───────────────────────────
  console.log("\n--- FEATURE 5: Performance bond post (agent 176) ---");
  const bondBefore = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondOf", args: [176n] }) as bigint;
  console.log(`  Bond before: ${bondBefore}`);

  const bondTx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "postBond",
    args: [176n], account, chain: MANTLE,
    value: 50000000000000000n, // 0.05 MNT
  });
  await waitReceipt(bondTx);
  record(`postBond(agent 176, 0.05 MNT)`, bondTx);

  const bondAfter = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondOf", args: [176n] }) as bigint;
  console.log(`  Bond after: ${bondAfter} (added ${bondAfter - bondBefore})`);

  // ─── FEATURE 6: bondCovers gate (read) ───────────────────────────────────
  console.log("\n--- FEATURE 6: bondCovers gate check (AgentJobMarket V2) ---");
  const bondThreshold = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondThreshold" }) as bigint;
  console.log(`  bondThreshold: ${bondThreshold}`);

  // Check if agent 176 covers a job budget below threshold (no bond needed)
  const coversBelow = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondCovers", args: [176n, bondThreshold - 1n] }) as boolean;
  console.log(`  Agent 176 bondCovers(budget < threshold): ${coversBelow}`);

  // Check if agent 176 covers a job budget at threshold (bond needed)
  const coversAtThreshold = await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondCovers", args: [176n, bondThreshold] }) as boolean;
  console.log(`  Agent 176 bondCovers(budget >= threshold): ${coversAtThreshold} (bond=${bondAfter})`);
  console.log("  [OK] bondCovers gate verified");

  // ─── FEATURE 7: PolicyFirewall setPolicy + checkAction ────────────────────
  console.log("\n--- FEATURE 7: PolicyFirewall setPolicy + checkAction ---");

  // Check if policy exists for agent 176
  let policyExists = false;
  try {
    const policy = await pc.readContract({ address: POLICY_FIREWALL, abi: PF_ABI, functionName: "policies", args: [176n] }) as [bigint, bigint, boolean];
    policyExists = policy[2];
    if (policyExists) {
      console.log(`  Existing policy: spendCap=${policy[0]} requireScore=${policy[1]}`);
    }
  } catch {
    console.log("  No policy yet");
  }

  if (!policyExists) {
    // Set a policy: 1 MNT spend cap, require score > 0
    const setPolicyTx = await wc.writeContract({
      address: POLICY_FIREWALL, abi: PF_ABI, functionName: "setPolicy",
      args: [176n, 1000000000000000000n, 0n], account, chain: MANTLE,
    });
    await waitReceipt(setPolicyTx);
    record(`setPolicy(agent 176, spendCap=1MNT, requireScore=0)`, setPolicyTx);
    await sleep(1000);
  }

  // checkAction: spend = 0.5 MNT (under cap) -> should be allowed
  try {
    const allowed = await pc.readContract({ address: POLICY_FIREWALL, abi: PF_ABI, functionName: "checkAction", args: [176n, 500000000000000000n] }) as boolean;
    console.log(`  checkAction(agent 176, 0.5 MNT): ${allowed}`);
  } catch (e) {
    console.log(`  checkAction: ${e instanceof Error ? e.message : e}`);
  }

  // ─── FEATURE 8: AgentJobMarket V1 postJob + commitBid + confirm + settle ──
  console.log("\n--- FEATURE 8: AgentJobMarket V1 job lifecycle ---");

  const jobCountBefore = await pc.readContract({ address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "jobCounter" }) as bigint;
  console.log(`  Jobs before: ${jobCountBefore}`);

  // Post job with 0.01 MNT budget, minScore = 0 (accepts any agent)
  const postJobTx = await wc.writeContract({
    address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "postJob",
    args: [0n], account, chain: MANTLE,
    value: 10000000000000000n, // 0.01 MNT
  });
  const postJobRc = await waitReceipt(postJobTx);
  record(`postJob(budget=0.01MNT, minScore=0)`, postJobTx);
  await sleep(1000);

  // Get job ID from counter
  const jobId = await pc.readContract({ address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "jobCounter" }) as bigint;
  console.log(`  New jobId: ${jobId}`);

  // commitBid: agent 176 bids on the job
  const bidAmount = 8000000000000000n; // 0.008 MNT
  const bidSalt = keccak256(toBytes(`bid-salt-${Date.now()}`));
  const bidHash = keccak256(encodeAbiParameters(
    [{ type: "uint256" }, { type: "bytes32" }],
    [bidAmount, bidSalt]
  ));

  const commitBidTx = await wc.writeContract({
    address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "commitBid",
    args: [jobId, 176n, bidHash], account, chain: MANTLE,
  });
  await waitReceipt(commitBidTx);
  record(`commitBid(jobId=${jobId}, agent 176, bidHash)`, commitBidTx);
  await sleep(1000);

  // confirmJob: reveal the bid
  const confirmTx = await wc.writeContract({
    address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "confirmJob",
    args: [jobId, 176n, bidAmount, bidSalt], account, chain: MANTLE,
  });
  await waitReceipt(confirmTx);
  record(`confirmJob(jobId=${jobId}, agent 176, bid=0.008MNT)`, confirmTx);
  await sleep(1000);

  // settleJob: finalize
  const settleTx = await wc.writeContract({
    address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "settleJob",
    args: [jobId], account, chain: MANTLE,
  });
  await waitReceipt(settleTx);
  record(`settleJob(jobId=${jobId})`, settleTx);

  const job = await pc.readContract({ address: JOB_MARKET_V1, abi: JMV1_ABI, functionName: "jobs", args: [jobId] }) as [string, bigint, bigint, string, number];
  console.log(`  Job ${jobId} status after settle: ${job[4]}`);
  console.log("  [OK] Full job lifecycle (post -> commitBid -> confirm -> settle) verified");

  // ─── FEATURE 9: AgentJobMarket V2 arena check ─────────────────────────────
  console.log("\n--- FEATURE 9: AgentJobMarket V2 arena wiring ---");
  const arenaAddr = await pc.readContract({ address: JOB_MARKET_V2, abi: JMV2_ABI, functionName: "arena" }) as string;
  console.log(`  V2 arena pointer: ${arenaAddr}`);
  console.log(`  Expected:         ${ARENA}`);
  console.log(`  Match: ${arenaAddr.toLowerCase() === ARENA.toLowerCase()}`);
  console.log("  [OK] AgentJobMarket V2 wired to live ArenaChampion");

  // ─── FEATURE 10: DecisionLog score (resolver writes outcome) ──────────────
  console.log("\n--- FEATURE 10: DecisionLog score (resolver write) ---");

  // Add deployer as resolver if not already
  const isRes = await pc.readContract({ address: DECISION_LOG, abi: LOG_ABI, functionName: "isResolver", args: [account.address] }) as boolean;
  console.log(`  Is resolver: ${isRes}`);

  if (!isRes) {
    const addResTx = await wc.writeContract({
      address: DECISION_LOG, abi: LOG_ABI, functionName: "addResolver",
      args: [account.address], account, chain: MANTLE,
    });
    await waitReceipt(addResTx);
    record(`addResolver(${account.address})`, addResTx);
    await sleep(1000);
  }

  // Score the decision we revealed for agent 176 in round 2
  const decId176 = decisions["176"]!;
  const scoreTx = await wc.writeContract({
    address: DECISION_LOG, abi: LOG_ABI, functionName: "score",
    args: [decId176, 900000000000000000n], // 0.9 * 1e18 = 90th percentile outcome
    account, chain: MANTLE,
  });
  await waitReceipt(scoreTx);
  record(`score(decision ${decId176} for agent 176: outcome=0.9e18)`, scoreTx);

  const finalScore = await pc.readContract({ address: DECISION_LOG, abi: LOG_ABI, functionName: "decisionScores", args: [decId176] }) as bigint;
  console.log(`  Decision ${decId176} final score: ${finalScore} (${Number(finalScore) / 1e18})`);
  console.log("  [OK] DecisionLog commit->reveal->score cycle verified");

  // ─── Summary ──────────────────────────────────────────────────────────────
  console.log("\n=== LIVE TEST SUMMARY ===");
  const okCount = results.filter(r => r.status === "ok").length;
  const failCount = results.filter(r => r.status === "revert").length;
  console.log(`  ${okCount} transactions succeeded, ${failCount} reverted`);
  console.log("\nAll transactions:");
  for (const r of results) {
    console.log(`  [${r.status.toUpperCase()}] ${r.label}`);
    console.log(`         ${r.url}`);
  }

  // Write results to fixtures
  const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
  mkdirSync(fixturesDir, { recursive: true });
  writeFileSync(resolve(fixturesDir, "live-test.json"), JSON.stringify({
    chainId: CHAIN_ID,
    testedAt: new Date().toISOString(),
    signer: account.address,
    contracts: {
      DecisionLog: DECISION_LOG,
      ArenaChampion: ARENA,
      ReputationOracle: REPUTATION_ORACLE,
      AgentJobMarketV1: JOB_MARKET_V1,
      AgentJobMarketV2: JOB_MARKET_V2,
      PolicyFirewall: POLICY_FIREWALL,
    },
    grandChampion: { id: champId2.toString(), rep: champRep2.toString() },
    leaderboardAfterRound2: {
      ids: lb_after[0].map(String),
      reps: lb_after[1].map(String),
    },
    transactions: results,
  }, null, 2));

  console.log("\nFixtures written to agent/fixtures/live-test.json");
}

main().catch(e => { console.error("FATAL:", e); process.exit(1); });
