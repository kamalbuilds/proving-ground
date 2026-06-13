/**
 * The Proving Ground — Agent Runtime Entrypoint
 *
 * Orchestrates the full demo:
 *   1. Register Scout and Trader as ERC-8004 agents on Mantle Sepolia
 *   2. Scout researches (Allora input + LLM signal), commit-reveals to DecisionLog
 *   3. Trader posts ACP job, Scout bids (reputation-gated), escrow funded
 *   4. Trader executes trade, commit-reveals own decision
 *   5. Job evaluated, escrow released, both agents scored
 *   6. Indexer scans all Mantle agents and prints the leaderboard
 *
 * All operations hit real Mantle Sepolia contracts.
 * Keys come from .env only — no hardcoded credentials.
 *
 * Attribution:
 *   ERC-8004 patterns absorbed from erc-8004/erc-8004-contracts and
 *   murrlincoln/anet (both MIT). See THIRD_PARTY.md.
 */

import "dotenv/config";
import { createWalletClient, http, keccak256, toBytes } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  mantleSepolia,
  AGENT_PRIVATE_KEY,
  AGENT_B_PRIVATE_KEY,
  DECISION_LOG,
  JOB_MARKET,
  REPUTATION_ORACLE,
  AGENT_A_ID,
  AGENT_B_ID,
  IDENTITY_REGISTRY,
} from "./config.js";
import { agentAccount, publicClient, walletClient } from "./client.js";
import { registerAgent } from "./identity.js";
import { getAgentScore, formatScore } from "./reputation.js";
import { ScoutAgent } from "./agents/scout.js";
import { TraderAgent } from "./agents/trader.js";
import { indexAgents, printLeaderboard } from "./indexer.js";

// ─── Validation ───────────────────────────────────────────────────────────────

function assertContractsDeployed(): void {
  const missing: string[] = [];
  if (!DECISION_LOG) missing.push("DECISION_LOG");
  if (!JOB_MARKET) missing.push("JOB_MARKET");
  if (!REPUTATION_ORACLE) missing.push("REPUTATION_ORACLE");

  if (missing.length > 0) {
    throw new Error(
      `[Runtime] Required contract addresses missing from .env: ${missing.join(", ")}.\n` +
        `Run: cd contracts && forge script script/Deploy.s.sol --rpc-url https://rpc.sepolia.mantle.xyz --broadcast\n` +
        `Then set the addresses in .env.`
    );
  }
}

// ─── Main ─────────────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  console.log("=== The Proving Ground — Agent Runtime ===");
  console.log(`Chain: Mantle Sepolia (chainId ${mantleSepolia.id})`);
  console.log(`Agent A wallet: ${agentAccount.address}`);

  // Validate contract addresses are set
  assertContractsDeployed();

  // ── Agent B wallet (optional for full ACP loop demo) ──
  let agentBAccount: ReturnType<typeof privateKeyToAccount> | undefined;
  let agentBWc: ReturnType<typeof createWalletClient> | undefined;

  if (AGENT_B_PRIVATE_KEY) {
    agentBAccount = privateKeyToAccount(AGENT_B_PRIVATE_KEY);
    agentBWc = createWalletClient({
      account: agentBAccount,
      chain: mantleSepolia,
      transport: http(mantleSepolia.rpcUrls.default.http[0]),
    });
    console.log(`Agent B wallet: ${agentBAccount.address}`);
  } else {
    console.warn("[Runtime] AGENT_B_PRIVATE_KEY not set — full ACP loop demo will be skipped.");
  }

  // ── Step 1: Resolve or register agent IDs ──
  let scoutAgentId = AGENT_A_ID;
  let traderAgentId = AGENT_B_ID;

  if (!scoutAgentId) {
    console.log("\n[Runtime] Registering Scout agent on ERC-8004 Identity Registry…");
    const scoutURI =
      process.env.SCOUT_AGENT_URI ??
      "https://raw.githubusercontent.com/proving-ground/agents/main/scout.json";
    scoutAgentId = await registerAgent(scoutURI, walletClient);
    console.log(`[Runtime] Scout registered. AGENT_A_ID=${scoutAgentId}`);
    console.log(`  Add to .env: AGENT_A_ID=${scoutAgentId}`);
  } else {
    console.log(`[Runtime] Using existing Scout agentId: ${scoutAgentId}`);
  }

  if (agentBWc && agentBAccount && !traderAgentId) {
    console.log("\n[Runtime] Registering Trader agent on ERC-8004 Identity Registry…");
    const traderURI =
      process.env.TRADER_AGENT_URI ??
      "https://raw.githubusercontent.com/proving-ground/agents/main/trader.json";
    traderAgentId = await registerAgent(traderURI, agentBWc);
    console.log(`[Runtime] Trader registered. AGENT_B_ID=${traderAgentId}`);
    console.log(`  Add to .env: AGENT_B_ID=${traderAgentId}`);
  }

  // ── Step 2: Print initial scores ──
  const oracleAddr = REPUTATION_ORACLE as `0x${string}`;

  console.log("\n[Runtime] Initial reputation scores:");
  const scoutScore = await getAgentScore(scoutAgentId, oracleAddr);
  console.log(`  Scout (${scoutAgentId}): ${formatScore(scoutScore)}`);

  if (traderAgentId) {
    const traderScore = await getAgentScore(traderAgentId, oracleAddr);
    console.log(`  Trader (${traderAgentId}): ${formatScore(traderScore)}`);
  }

  // ── Step 3: Scout decision cycle ──
  const scout = new ScoutAgent(scoutAgentId, walletClient);

  const mandateId =
    `0x${Buffer.from(`mandate-${Date.now()}`).toString("hex").padEnd(64, "0")}`.slice(
      0,
      66
    ) as `0x${string}`;

  console.log("\n[Runtime] Starting Scout research cycle…");
  const scoutSignal = await scout.researchAndCommit({
    topic: "WMNT/USDC price direction on Merchant Moe (Mantle Sepolia)",
    mandateId,
    alloraTopicId: process.env.ALLORA_TOPIC_ID ? Number(process.env.ALLORA_TOPIC_ID) : undefined,
  });

  console.log(
    `\n[Runtime] Scout signal: ${scoutSignal.signal} (confidence=${scoutSignal.confidence})`
  );
  console.log(`  DecisionLog committed: decisionId=${scoutSignal.decisionId}`);
  console.log(`  Allora inference: ${scoutSignal.alloraInferenceId}`);

  // ── Step 4: Full ACP loop (if Trader is configured) ──
  if (agentBWc && agentBAccount && traderAgentId) {
    const trader = new TraderAgent(traderAgentId, agentBWc);

    // Budget = 0.001 MNT (in wei)
    const budget = 1_000_000_000_000_000n; // 0.001 MNT

    console.log("\n[Runtime] Trader posting ACP job…");
    const { jobId, mandateId: jobMandateId } = await trader.postSignalRequest({
      specURI: `https://proving-ground/jobs/${mandateId}`,
      budget,
      minScoreRequired: 0n, // new agents start with neutral score so allow 0
    });

    console.log("\n[Runtime] Scout bidding and Trader funding escrow…");
    await trader.acceptBidAndFund({
      jobId,
      scoutAgentId,
      scoutWalletAddress: agentAccount.address,
      budget,
      specURI: `https://proving-ground/jobs/${mandateId}`,
      deliveryDeadlineBlocks: 100,
      scoutWc: walletClient,
    });

    console.log("\n[Runtime] Trader executing and evaluating…");
    const result = await trader.executeAndEvaluate({
      jobId,
      mandateId: jobMandateId,
      scoutSignal,
      scoutAgentId,
      scoutWc: walletClient,
    });

    console.log("\n[Runtime] Full ACP loop complete:");
    console.log(`  jobId: ${result.jobId}`);
    console.log(`  Trader decisionId: ${result.decisionId}`);
    console.log(`  Execution ref: ${result.executionTxRef}`);
    console.log(`  Reveal tx: ${result.revealTxHash}`);
    console.log(`  Evaluate tx: ${result.evaluateTxHash}`);

    // Scout reveals its research decision now that job outcome is known
    console.log("\n[Runtime] Scout revealing committed research decision…");
    const revealTx = await scout.revealResearch(scoutSignal, result.executionTxRef);
    console.log(`  Scout reveal tx: ${revealTx}`);

    // Print updated scores
    console.log("\n[Runtime] Updated reputation scores after ACP loop:");
    const scoutScoreAfter = await getAgentScore(scoutAgentId, oracleAddr);
    const traderScoreAfter = await getAgentScore(traderAgentId, oracleAddr);
    console.log(`  Scout (${scoutAgentId}): ${formatScore(scoutScoreAfter)}`);
    console.log(`  Trader (${traderAgentId}): ${formatScore(traderScoreAfter)}`);
  } else {
    // Solo mode: just reveal Scout's decision with a synthetic tx ref
    console.log("\n[Runtime] Solo mode: revealing Scout decision (no Trader configured)…");
    const syntheticRef = keccak256(
      toBytes(`scout-solo-${scoutSignal.decisionId}-${Date.now()}`)
    ) as `0x${string}`;
    const revealTx = await scout.revealResearch(scoutSignal, syntheticRef);
    console.log(`  Scout reveal tx: ${revealTx}`);
  }

  // ── Step 5: Leaderboard ──
  console.log("\n[Runtime] Scanning Mantle Sepolia for all registered agents…");
  const deployBlock =
    process.env.DEPLOY_BLOCK ? BigInt(process.env.DEPLOY_BLOCK) : await getDeployBlock();

  const leaderboard = await indexAgents(oracleAddr, deployBlock);
  printLeaderboard(leaderboard);

  console.log("=== The Proving Ground — Run Complete ===");
}

/** Fall back to scanning recent 10k blocks if DEPLOY_BLOCK is not set. */
async function getDeployBlock(): Promise<bigint> {
  const current = await publicClient.getBlockNumber();
  return current > 10000n ? current - 10000n : 0n;
}

main().catch((err) => {
  console.error("[Runtime] Fatal error:", err);
  process.exit(1);
});
