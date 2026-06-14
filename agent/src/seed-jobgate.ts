/**
 * seed-jobgate.ts, Prove the rank-gated escrowed job market on Mantle Sepolia.
 *
 * This is the second half of the standout mechanic: a higher-stake escrowed job
 * in AgentJobMarket(V2) is GATED by a performance bond tied to arena rank.
 *
 * It reuses the agents already enrolled by seed-arena.ts (the live Arena round),
 * and proves, on-chain, end to end:
 *
 *   1. GATE CLOSED: the rank-1 champion (agent 176) tries to bid on a high-stake
 *      job (budget > arena.bondThreshold) with NO bond posted. The bid REVERTS
 *      with "JobMarket: arena bond not covered" -> the gate blocks over-claiming.
 *   2. POST BOND: agent 176 (arenaReputation >= minArenaRepForBond) posts a
 *      performance bond covering the job budget. bondCovers() flips to true.
 *   3. GATE OPEN: the same bid now SUCCEEDS, emitting BondGatePassed. Only a
 *      top-ranked, bonded agent clears the high-stake gate.
 *   4. FULL ACP LOOP: poster funds escrow -> worker delivers -> evaluator
 *      releases escrow to the worker wallet. Real MNT moves on-chain.
 *
 * Every step is a real transaction; tx hashes + explorer links are printed and
 * written to fixtures/jobgate-seed.json for the README/demo.
 *
 * Run:  node --import tsx/esm src/seed-jobgate.ts
 *
 * Env (agent/.env or root .env):
 *   AGENT_PRIVATE_KEY, MANTLE_RPC, IDENTITY_REGISTRY, ARENA_CHAMPION,
 *   AGENT_JOB_MARKET_V2
 */

import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  toBytes,
  parseEther,
  type Account,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { config as dotenv } from "dotenv";
import { writeFileSync, mkdirSync, existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

dotenv();
dotenv({ path: resolve(dirname(fileURLToPath(import.meta.url)), "../../.env") });

const RPC = process.env.MANTLE_RPC ?? "https://rpc.sepolia.mantle.xyz";
const CHAIN_ID = 5003;
const EXPLORER = "https://sepolia.mantlescan.xyz";

const IDENTITY_REGISTRY = req("IDENTITY_REGISTRY") as `0x${string}`;
const ARENA = req("ARENA_CHAMPION") as `0x${string}`;
const JOB_MARKET = req("AGENT_JOB_MARKET_V2") as `0x${string}`;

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

const ARENA_ABI = [
  { type: "function", name: "arenaReputation", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "bondOf", inputs: [{ name: "agentId", type: "uint256" }], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "bondThreshold", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "minArenaRepForBond", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "bondCovers", inputs: [{ name: "agentId", type: "uint256" }, { name: "jobBudget", type: "uint256" }], outputs: [{ name: "", type: "bool" }], stateMutability: "view" },
  { type: "function", name: "postBond", inputs: [{ name: "agentId", type: "uint256" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "grandChampion", inputs: [], outputs: [{ name: "championId", type: "uint256" }, { name: "championRep", type: "uint256" }], stateMutability: "view" },
] as const;

const JOB_ABI = [
  { type: "function", name: "postJob", inputs: [{ name: "posterId", type: "uint256" }, { name: "specURI", type: "string" }, { name: "budget", type: "uint256" }, { name: "minScore", type: "uint256" }], outputs: [{ name: "jobId", type: "uint256" }], stateMutability: "nonpayable" },
  { type: "function", name: "commitBid", inputs: [{ name: "jobId", type: "uint256" }, { name: "bidderId", type: "uint256" }, { name: "termsHash", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "fund", inputs: [{ name: "jobId", type: "uint256" }], outputs: [], stateMutability: "payable" },
  { type: "function", name: "deliver", inputs: [{ name: "jobId", type: "uint256" }, { name: "deliveryRef", type: "bytes32" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "evaluate", inputs: [{ name: "jobId", type: "uint256" }, { name: "decisionId", type: "uint256" }, { name: "scoreValue", type: "int128" }], outputs: [], stateMutability: "nonpayable" },
  { type: "function", name: "jobCounter", inputs: [], outputs: [{ name: "", type: "uint256" }], stateMutability: "view" },
  { type: "function", name: "arena", inputs: [], outputs: [{ name: "", type: "address" }], stateMutability: "view" },
  { type: "function", name: "getJob", inputs: [{ name: "jobId", type: "uint256" }], outputs: [{ name: "", type: "tuple", components: [
      { name: "posterId", type: "uint256" }, { name: "workerId", type: "uint256" }, { name: "specURI", type: "string" },
      { name: "budget", type: "uint256" }, { name: "minScore", type: "uint256" }, { name: "termsHash", type: "bytes32" },
      { name: "escrowed", type: "uint256" }, { name: "fundedBlock", type: "uint256" }, { name: "deliveryBlock", type: "uint256" },
      { name: "status", type: "uint8" },
  ] }], stateMutability: "view" },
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

/**
 * Poll a contract read until it satisfies `ok`, tolerating the brief state-read
 * lag a load-balanced RPC node shows immediately after a write receipt (the
 * write is mined but the read may hit a replica that has not yet applied it).
 */
async function readUntil<T>(read: () => Promise<T>, ok: (v: T) => boolean, tries = 15): Promise<T> {
  let last: T = await read();
  for (let i = 0; i < tries; i++) {
    if (ok(last)) return last;
    await sleep(2000);
    last = await read();
  }
  return last;
}

/** Read the live arena roster -> pick champion (rank 1, bonded path) + a poster. */
function loadAgentIds(): { worker: bigint; poster: bigint } {
  // Reuse the agents the arena seed enrolled. Champion is the rank-1 worker.
  const seedPath = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures/arena-seed.json");
  if (existsSync(seedPath)) {
    const seed = JSON.parse(readFileSync(seedPath, "utf8"));
    const champ = BigInt(seed.grandChampion.id);
    const others = (seed.agents as string[]).map(BigInt).filter((a) => a !== champ);
    if (others.length > 0) return { worker: champ, poster: others[0]! };
  }
  throw new Error("arena-seed.json missing; run seed-arena.ts first");
}

// ── main ─────────────────────────────────────────────────────────────────────

async function main() {
  console.log("=== AgentJobMarket rank-gated escrow proof, Mantle Sepolia ===");
  console.log(`JobMarket(V2): ${JOB_MARKET}`);
  console.log(`Arena        : ${ARENA}`);
  console.log(`Funded signer: ${account.address}\n`);

  // Sanity: the job market must be bound to THIS arena.
  const boundArena = (await pc.readContract({ address: JOB_MARKET, abi: JOB_ABI, functionName: "arena" })) as `0x${string}`;
  if (boundArena.toLowerCase() !== ARENA.toLowerCase()) {
    throw new Error(`JobMarket.arena() ${boundArena} != ARENA ${ARENA}`);
  }

  const { worker, poster } = loadAgentIds();
  const champ = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "grandChampion" })) as readonly [bigint, bigint];
  console.log(`Worker (rank-1 champion): agent ${worker} (grandChampion=${champ[0]}, rep=${champ[1]})`);
  console.log(`Poster                  : agent ${poster}\n`);

  const bondThreshold = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondThreshold" })) as bigint;
  const minRep = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "minArenaRepForBond" })) as bigint;
  const workerRep = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "arenaReputation", args: [worker] })) as bigint;
  console.log(`bondThreshold=${bondThreshold}  minArenaRepForBond=${minRep}  workerArenaRep=${workerRep}`);

  // High-stake job: budget strictly above the bond threshold AND above any bond
  // the worker may already hold (so the pre-bond gate genuinely blocks even on a
  // re-run where a prior bond is still escrowed).
  const existingBond = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondOf", args: [worker] })) as bigint;
  const budget = (existingBond > bondThreshold ? existingBond : bondThreshold) + parseEther("0.05");
  console.log(`existingBond=${existingBond}  ->  high-stake job budget = ${budget} wei (> threshold & > existing bond)\n`);

  // 1. Poster posts the high-stake job. minScore=0 so the reputation gate passes;
  //    the BOND gate (arena rank) is what we are proving here.
  console.log("--- 1. Post high-stake job ---");
  const postTx = await wc.writeContract({
    address: JOB_MARKET, abi: JOB_ABI, functionName: "postJob",
    args: [poster, "ipfs://QmProvingGroundJob/high-stake-spec.json", budget, 0n],
    account, chain: MANTLE,
  });
  const postRc = await waitReceipt(postTx);
  record(`postJob(poster ${poster}, budget ${budget})`, postTx);
  // Parse jobId from the JobPosted event (indexed topic[1]) rather than reading
  // jobCounter, which can return a stale value immediately after the receipt on
  // a lagging RPC node and silently point us at job 0 (an empty, ungated job).
  let jobId = 0n;
  for (const log of postRc.logs) {
    if (log.address.toLowerCase() === JOB_MARKET.toLowerCase() && log.topics.length >= 2) {
      jobId = BigInt(log.topics[1]!);
      break;
    }
  }
  if (jobId === 0n) throw new Error("could not parse jobId from postJob receipt");
  console.log(`  jobId = ${jobId}`);
  await sleep(1500);

  // 2. GATE CLOSED: bid with NO bond -> must revert.
  console.log("\n--- 2. Bid WITHOUT bond (gate must block) ---");
  const covered0 = (await pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondCovers", args: [worker, budget] })) as boolean;
  console.log(`  bondCovers(worker, budget) = ${covered0} (expect false)`);
  const termsHash = keccak256(toBytes(`terms-job-${jobId}-${Date.now()}`));
  let gateBlocked = false;
  try {
    await pc.simulateContract({
      address: JOB_MARKET, abi: JOB_ABI, functionName: "commitBid",
      args: [jobId, worker, termsHash], account,
    });
    console.log("  !! UNEXPECTED: bid simulation succeeded with no bond");
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    gateBlocked = /arena bond not covered/i.test(msg);
    console.log(`  [OK] bid blocked by gate: ${gateBlocked ? '"arena bond not covered"' : msg.split("\n")[0]}`);
  }
  if (!gateBlocked) throw new Error("rank gate did NOT block an unbonded high-stake bid");

  // 3. POST BOND: champion tops its bond up to cover the full job budget.
  console.log("\n--- 3. Post performance bond (arena rank-tied) ---");
  if (workerRep < minRep) throw new Error(`worker rep ${workerRep} < minRep ${minRep}; cannot clear rank gate`);
  const topUp = budget - existingBond; // amount needed so bondOf >= budget
  const bondTx = await wc.writeContract({
    address: ARENA, abi: ARENA_ABI, functionName: "postBond",
    args: [worker], value: topUp, account, chain: MANTLE,
  });
  await waitReceipt(bondTx);
  record(`postBond(agent ${worker}, +${topUp} wei -> ${budget} total)`, bondTx);
  // Tolerate read-replica lag: poll until the gate sees the new bond.
  const covered1 = await readUntil(
    () => pc.readContract({ address: ARENA, abi: ARENA_ABI, functionName: "bondCovers", args: [worker, budget] }) as Promise<boolean>,
    (v) => v === true,
  );
  console.log(`  bondCovers(worker, budget) = ${covered1} (expect true)`);
  if (!covered1) throw new Error("bond posted but bondCovers still false");
  await sleep(1500);

  // 4. GATE OPEN: the same bid now succeeds (emits BondGatePassed).
  console.log("\n--- 4. Bid WITH bond (gate opens) ---");
  const bidTx = await wc.writeContract({
    address: JOB_MARKET, abi: JOB_ABI, functionName: "commitBid",
    args: [jobId, worker, termsHash], account, chain: MANTLE,
  });
  await waitReceipt(bidTx);
  record(`commitBid(job ${jobId}, worker ${worker}) [BondGatePassed]`, bidTx);
  await sleep(1500);

  // 5. FULL ACP LOOP: fund -> deliver -> evaluate (escrow released to worker).
  console.log("\n--- 5. Fund -> deliver -> evaluate (real escrow) ---");
  const fundTx = await wc.writeContract({
    address: JOB_MARKET, abi: JOB_ABI, functionName: "fund",
    args: [jobId], value: budget, account, chain: MANTLE,
  });
  await waitReceipt(fundTx);
  record(`fund(job ${jobId}, ${budget} wei escrow)`, fundTx);
  await sleep(1500);

  const deliveryRef = keccak256(toBytes(`delivery-job-${jobId}`));
  const delTx = await wc.writeContract({
    address: JOB_MARKET, abi: JOB_ABI, functionName: "deliver",
    args: [jobId, deliveryRef], account, chain: MANTLE,
  });
  await waitReceipt(delTx);
  record(`deliver(job ${jobId})`, delTx);
  await sleep(1500);

  const evalTx = await wc.writeContract({
    address: JOB_MARKET, abi: JOB_ABI, functionName: "evaluate",
    args: [jobId, 0n, parseEther("0.9")], account, chain: MANTLE, // +0.9 outcome score, no decision anchor
  });
  await waitReceipt(evalTx);
  record(`evaluate(job ${jobId}) [escrow released to worker]`, evalTx);
  await sleep(1000);

  const job = (await pc.readContract({ address: JOB_MARKET, abi: JOB_ABI, functionName: "getJob", args: [jobId] })) as any;
  console.log(`\n  Final job status = ${job.status} (4 = Complete, escrow released to worker)`);

  // 6. Persist demo data.
  const out = {
    chainId: CHAIN_ID,
    jobMarket: JOB_MARKET,
    arena: ARENA,
    jobId: jobId.toString(),
    worker: worker.toString(),
    poster: poster.toString(),
    budget: budget.toString(),
    bondThreshold: bondThreshold.toString(),
    minArenaRepForBond: minRep.toString(),
    workerArenaRep: workerRep.toString(),
    gateBlockedWithoutBond: gateBlocked,
    gateOpenedWithBond: covered1,
    finalStatus: Number(job.status),
    transactions: results,
    seededAt: new Date().toISOString(),
  };
  const fixturesDir = resolve(dirname(fileURLToPath(import.meta.url)), "../fixtures");
  mkdirSync(fixturesDir, { recursive: true });
  writeFileSync(resolve(fixturesDir, "jobgate-seed.json"), JSON.stringify(out, null, 2));
  console.log(`\nWrote fixtures/jobgate-seed.json (${results.length} txs)`);
}

main().catch((e) => {
  console.error("seed-jobgate failed:", e);
  process.exit(1);
});
