/**
 * seed-arena.ts, Seed the live ArenaChampion benchmark on Mantle Sepolia.
 *
 * Produces a real, on-chain demonstrable benchmark round:
 *   1. Register 3 ERC-8004 agents (owned by the funded key).
 *   2. Enroll all 3 into the Arena (seed reputation 1e18 each).
 *   3. Open a benchmark round with a fixed reference return series.
 *   4. For each agent: commit + EIP-712-reveal a prediction decision, then
 *      submitBenchmark (on-chain risk-adjusted score computed by the contract).
 *   5. Run challenges so the winner siphons reputation from the loser and the
 *      on-chain leaderboard reorders. Print the final leaderboard + champion.
 *
 * Every step is a real transaction; tx hashes + explorer links are printed and
 * written to fixtures/arena-seed.json for the README/demo.
 *
 * Run:  node --import tsx/esm src/seed-arena.ts
 *
 * Env (agent/.env or root .env):
 *   AGENT_PRIVATE_KEY, MANTLE_RPC, IDENTITY_REGISTRY, DECISION_LOG,
 *   ARENA_CHAMPION, AGENT_JOB_MARKET_V2 (optional)
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodeAbiParameters,
  toBytes,
  encodePacked,
  type Account,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { config as dotenv } from "dotenv";
import { writeFileSync, mkdirSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

dotenv();
// also load root .env if present (addresses live there)
dotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env") });

const RPC = process.env.MANTLE_RPC ?? "https://rpc.sepolia.mantle.xyz";
const CHAIN_ID = 5003;
const EXPLORER = "https://sepolia.mantlescan.xyz";

const IDENTITY_REGISTRY = req("IDENTITY_REGISTRY") as `0x${string}`;
const DECISION_LOG = req("DECISION_LOG") as `0x${string}`;
const ARENA = req("ARENA_CHAMPION") as `0x${string}`;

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
const pc = createPublicClient({ chain: MANTLE, transport: http(RPC) });
const wc: WalletClient = createWalletClient({ account, chain: MANTLE, transport: http(RPC) });

// ── ABIs ─────────────────────────────────────────────────────────────────────

const IDENTITY_ABI = [
  { type: "function", name: "register", inputs: [{ name: "agentURI", type: "string" }], outputs: [{ name: "agentId", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "ownerOf", inputs: [{ name: "id", type: "uint256" }], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  { type: "function", name: "getAgentWallet", inputs: [{ name: "id", type: "uint256" }], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
] as const;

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
] as const;

const ARENA_ABI = [
  { type: "function", name: "enroll", inputs: [{ name: "agentId", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "enrolled", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "openRound", inputs: [{ name: "inputReturns", type: "int256[]" }], outputs: [{ name: "roundId", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "currentRoundId", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "submitBenchmark", inputs: [{ name: "roundId", type: "uint256" }, { name: "agentId", type: "uint256" }, { name: "predictedReturns", type: "int256[]" }, { name: "decisionId", type: "uint256" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "getSubmission", inputs: [{ name: "roundId", type: "uint256" }, { name: "agentId", type: "uint256" }], outputs: [{ name: "decisionId", type: "uint256" }, { name: "riskAdjustedScore", type: "int256" }, { name: "submitBlock", type: "uint256" }, { name: "exists", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "challenge", inputs: [{ name: "roundId", type: "uint256" }, { name: "challengerId", type: "uint256" }, { name: "defenderId", type: "uint256" }], outputs: [{ name: "challengeId", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "arenaReputation", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "leaderboard", inputs: [], outputs: [{ name: "ids", type: "uint256[]" }, { name: "reps", type: "uint256[]" }], stateMutability: "view" },
  { type: "function", name: "grandChampion", inputs: [], outputs: [{ name: "championId", type: "uint256" }, { name: "championRep", type: "uint256" }], stateMutability: "view" },
] as const;

// ── helpers ────────────────────────────────────────────────────────────────────

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

interface TxResult { label: string; tx: `0x${string}`; url: string; }
const results: TxResult[] = [];
function record(label: string, tx: `0x${string}`) {
  const url = `${EXPLORER}/tx/${tx}`;
  results.push({ label, tx, url });
  console.log(`  [OK] ${label}\n       ${url}`);
}

async function waitReceipt(hash: `0x${string}`) {
  for (let i = 0; i < 30; i++) {
    try {
      return await pc.waitForTransactionReceipt({ hash });
    } catch (e) {
      const m = (e instanceof Error ? e.message : String(e)).toLowerCase();
      const lag = m.includes("receipt") || m.includes("could not be found") || m.includes("missing trie");
      if (!lag || i === 29) throw e;
      await sleep(3000);
    }
  }
  throw new Error(`receipt timeout ${hash}`);
}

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

async function registerAgent(uri: string): Promise<bigint> {
  const hash = await wc.writeContract({
    address: IDENTITY_REGISTRY, abi: IDENTITY_ABI, functionName: "register",
    args: [uri], account, chain: MANTLE,
  });
  const rc = await waitReceipt(hash);
  record(`register(${uri})`, hash);
  let id = 0n;
  for (const log of rc.logs) {
    if (log.topics.length === 4) { id = BigInt(log.topics[3]!); break; }
  }
  if (id === 0n) throw new Error("could not parse agentId from register receipt");
  return id;
}

/** commit + reveal a benchmark prediction decision; returns decisionId. */
async function commitRevealDecision(agentId: bigint, modelRunId: string, predictions: bigint[]): Promise<bigint> {
  const decision: DecisionPayload = {
    agentId,
    mandateId: keccak256(toBytes("arena-benchmark")),
    actionType: "benchmark",
    payload: encodeAbiParameters([{ type: "int256[]" }], [predictions]),
    alloraInferenceId: ("0x" + "00".repeat(32)) as `0x${string}`,
    modelRunId,
  };
  const salt = keccak256(toBytes(`salt-${agentId}-${Date.now()}`));
  const ch = commitHashOf(decision, salt);

  const commitTx = await wc.writeContract({
    address: DECISION_LOG, abi: LOG_ABI, functionName: "commit",
    args: [agentId, ch, decision.mandateId], account, chain: MANTLE,
  });
  const crc = await waitReceipt(commitTx);
  record(`commit(agent ${agentId})`, commitTx);

  // decisionId is emitted in DecisionCommitted (topic[1]); read decisionCounter via logs.
  // Simpler: read it from the first indexed topic of the commit event.
  let decisionId = 0n;
  for (const log of crc.logs) {
    if (log.address.toLowerCase() === DECISION_LOG.toLowerCase() && log.topics.length >= 2) {
      decisionId = BigInt(log.topics[1]!);
      break;
    }
  }
  if (decisionId === 0n) throw new Error("could not parse decisionId");

  const sig = await signDecision(decision);
  const txRef = keccak256(toBytes(`exec-${agentId}-${decisionId}`));
  const revealTx = await wc.writeContract({
    address: DECISION_LOG, abi: LOG_ABI, functionName: "reveal",
    args: [decisionId, {
      agentId: decision.agentId, mandateId: decision.mandateId, actionType: decision.actionType,
      payload: decision.payload, alloraInferenceId: decision.alloraInferenceId, modelRunId: decision.modelRunId,
    }, salt, sig, txRef, account.address],
    account, chain: MANTLE,
  });
  await waitReceipt(revealTx);
  record(`reveal(decision ${decisionId}, agent ${agentId})`, revealTx);
  return decisionId;
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== ArenaChampion live seed, Mantle Sepolia ===");
  console.log(`Arena: ${ARENA}`);
  console.log(`Funded signer: ${account.address}\n`);

  // Reference benchmark series (basis points). Same input for every agent.
  const reference = [120n, -80n, 200n, 50n, -30n, 90n]; // +1.2%, -0.8%, ...

  // 1. Register + enroll 3 agents.
  console.log("--- 1. Register + enroll 3 agents ---");
  const agentURIs = [
    "ipfs://QmArenaAlpha/agent-alpha.json",
    "ipfs://QmArenaBravo/agent-bravo.json",
    "ipfs://QmArenaCharlie/agent-charlie.json",
  ];
  const agentIds: bigint[] = [];
  for (const uri of agentURIs) {
    const id = await registerAgent(uri);
    console.log(`  agentId = ${id}`);
    await sleep(1500);
    const enrollTx = await wc.writeContract({
      address: ARENA, abi: ARENA_ABI, functionName: "enroll", args: [id], account, chain: MANTLE,
    });
    await waitReceipt(enrollTx);
    record(`enroll(agent ${id})`, enrollTx);
    agentIds.push(id);
    await sleep(1500);
  }
  const [alpha, bravo, charlie] = agentIds as [bigint, bigint, bigint];

  // 2. Open a benchmark round.
  console.log("\n--- 2. Open benchmark round ---");
  const openTx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "openRound", args: [reference], account, chain: MANTLE,
  });
  await waitReceipt(openTx);
  record("openRound(reference series)", openTx);
  const roundId = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "currentRoundId" })) as bigint;
  console.log(`  roundId = ${roundId}`);
  await sleep(1500);

  // 3. Each agent commits+reveals a prediction, then submits the benchmark.
  console.log("\n--- 3. Submit benchmarks (on-chain risk-adjusted score) ---");

  // Alpha: near-perfect predictor.
  const alphaPreds = reference.map((r) => r); // exact
  // Bravo: poor predictor (all zeros).
  const bravoPreds = reference.map(() => 0n);
  // Charlie: middling (half).
  const charliePreds = reference.map((r) => r / 2n);

  const predMap: Record<string, bigint[]> = {
    [alpha.toString()]: alphaPreds,
    [bravo.toString()]: bravoPreds,
    [charlie.toString()]: charliePreds,
  };
  const modelMap: Record<string, string> = {
    [alpha.toString()]: "free-llama-3.3-70b:alpha",
    [bravo.toString()]: "free-llama-3.3-70b:bravo",
    [charlie.toString()]: "free-llama-3.3-70b:charlie",
  };

  for (const id of agentIds) {
    const preds = predMap[id.toString()]!;
    const decisionId = await commitRevealDecision(id, modelMap[id.toString()]!, preds);
    await sleep(1500);
    const subTx = await wc.writeContract({
      address: ARENA, abi: ARENA_ABI, functionName: "submitBenchmark",
      args: [roundId, id, preds, decisionId], account, chain: MANTLE,
    });
    await waitReceipt(subTx);
    record(`submitBenchmark(agent ${id})`, subTx);
    const sub = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "getSubmission", args: [roundId, id] })) as readonly [bigint, bigint, bigint, boolean];
    console.log(`  agent ${id} risk-adjusted score = ${sub[1]}`);
    await sleep(1500);
  }

  // 4. Challenges: reorder the leaderboard on-chain.
  console.log("\n--- 4. Challenges (auto-siphon + leaderboard reorder) ---");
  console.log("  before:", await readLeaderboard());

  // Bravo (poor) challenges Alpha (best): Alpha wins, siphons from Bravo.
  let chTx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "challenge", args: [roundId, bravo, alpha], account, chain: MANTLE,
  });
  await waitReceipt(chTx);
  record(`challenge(${bravo} vs ${alpha})`, chTx);
  await sleep(1500);

  // Charlie (mid) challenges Bravo (poor): Charlie wins, siphons from Bravo.
  chTx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "challenge", args: [roundId, charlie, bravo], account, chain: MANTLE,
  });
  await waitReceipt(chTx);
  record(`challenge(${charlie} vs ${bravo})`, chTx);
  await sleep(1500);

  console.log("  after: ", await readLeaderboard());

  const champ = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "grandChampion" })) as readonly [bigint, bigint];
  console.log(`\n  GRAND CHAMPION: agent ${champ[0]} (rep ${champ[1]})`);

  // 5. Persist demo data.
  const out = {
    chainId: CHAIN_ID,
    arena: ARENA,
    roundId: roundId.toString(),
    reference: reference.map(String),
    agents: agentIds.map((id) => id.toString()),
    grandChampion: { id: champ[0].toString(), rep: champ[1].toString() },
    transactions: results,
    seededAt: new Date().toISOString(),
  };
  const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
  mkdirSync(fixturesDir, { recursive: true });
  writeFileSync(resolve(fixturesDir, "arena-seed.json"), JSON.stringify(out, null, 2));
  console.log(`\nWrote fixtures/arena-seed.json (${results.length} txs)`);
}

async function readLeaderboard(): Promise<string> {
  const [ids, reps] = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "leaderboard" })) as readonly [bigint[], bigint[]];
  return ids.map((id, i) => `#${i + 1} agent ${id} (${reps[i]})`).join("  ");
}

main().catch((e) => {
  console.error("seed-arena failed:", e);
  process.exit(1);
});
