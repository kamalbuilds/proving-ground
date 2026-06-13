/**
 * ACP job market helpers — full Virtuals Protocol ACP loop:
 * Request → Negotiate → Transaction (escrow) → Evaluate
 *
 * Each step is optionally backed by a DecisionLog commit so job lifecycle
 * events feed the reputation oracle.
 *
 * Attribution:
 *   ACP loop structure modelled on Virtuals Protocol ACP whitepaper.
 *   Budget-scaling pattern absorbed from murrlincoln/anet
 *   src/core/payments/budget.ts (MIT).
 */

import { keccak256, toBytes, type WalletClient, type Account } from "viem";
import { publicClient, walletClient, waitForReceiptWithRetry } from "./client.js";
import { JOB_MARKET_ABI } from "./abis.js";

// ─── JobStatus enum mirrors the contract ─────────────────────────────────────

export enum JobStatus {
  Open = 0,
  Negotiating = 1,
  Active = 2,
  Delivered = 3,
  Complete = 4,
  Disputed = 5,
  Refunded = 6,
}

// ─── Post Job (ACP Request) ───────────────────────────────────────────────────

export async function postJob(params: {
  posterId: bigint;
  specURI: string;
  budget: bigint; // wei
  minScore: bigint; // [0, 1e18]
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<{ jobId: bigint; txHash: `0x${string}` }> {
  const { posterId, specURI, budget, minScore, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(
    `[JobMarket] Posting job: posterId=${posterId}, budget=${budget}, minScore=${minScore}`
  );
  console.log(`  specURI: ${specURI}`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "postJob",
    // postJob is non-payable: escrow is funded later via fund(). Sending value
    // here would strand funds and then fund() would charge the budget again.
    args: [posterId, specURI, budget, minScore],
    account: wc.account as Account,
    chain: wc.chain,
  });

  const receipt = await waitForReceiptWithRetry(hash);

  // Extract jobId from JobPosted event (first indexed topic after sig = jobId)
  let jobId = 0n;
  for (const log of receipt.logs) {
    if (log.topics.length >= 2 && log.topics[1] !== undefined) {
      jobId = BigInt(log.topics[1]);
      break;
    }
  }

  console.log(`[JobMarket] Job posted. jobId=${jobId}, tx=${hash}`);
  return { jobId, txHash: hash };
}

// ─── Commit Bid (ACP Negotiation) ────────────────────────────────────────────

/**
 * The negotiation itself happens off-chain (XMTP); the agreed terms document
 * hash is committed here to bind the on-chain record to the off-chain conversation.
 */
export async function commitBid(params: {
  jobId: bigint;
  bidderId: bigint;
  termsDocument: string; // raw terms string; we hash it on the TS side
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<{ termsHash: `0x${string}`; txHash: `0x${string}` }> {
  const { jobId, bidderId, termsDocument, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  const termsHash = keccak256(toBytes(termsDocument));

  console.log(`[JobMarket] Committing bid: jobId=${jobId}, bidderId=${bidderId}`);
  console.log(`  termsHash: ${termsHash}`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "commitBid",
    args: [jobId, bidderId, termsHash],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[JobMarket] Bid committed. tx=${hash}`);
  return { termsHash, txHash: hash };
}

// ─── Fund Escrow (ACP Transaction) ───────────────────────────────────────────

export async function fundEscrow(params: {
  jobId: bigint;
  amount: bigint; // wei
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<`0x${string}`> {
  const { jobId, amount, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(`[JobMarket] Funding escrow: jobId=${jobId}, amount=${amount}`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "fund",
    args: [jobId],
    value: amount,
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[JobMarket] Escrow funded. tx=${hash}`);
  return hash;
}

// ─── Deliver Work ─────────────────────────────────────────────────────────────

export async function deliverWork(params: {
  jobId: bigint;
  deliveryRef: `0x${string}`; // IPFS CID as bytes32 or tx hash
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<`0x${string}`> {
  const { jobId, deliveryRef, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(`[JobMarket] Delivering work: jobId=${jobId}, ref=${deliveryRef}`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "deliver",
    args: [jobId, deliveryRef],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[JobMarket] Work delivered. tx=${hash}`);
  return hash;
}

// ─── Evaluate + Release Escrow (ACP Evaluation) ──────────────────────────────

export async function evaluateJob(params: {
  jobId: bigint;
  decisionId: bigint; // 0 if no DecisionLog entry
  scoreValue: bigint; // int128 as bigint, e.g. 8n * 10n**17n = 0.8e18
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<`0x${string}`> {
  const { jobId, decisionId, scoreValue, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(
    `[JobMarket] Evaluating job ${jobId}: score=${scoreValue}, decisionId=${decisionId}`
  );

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "evaluate",
    args: [jobId, decisionId, scoreValue],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[JobMarket] Job evaluated + escrow released. tx=${hash}`);
  return hash;
}

// ─── Get job info ──────────────────────────────────────────────────────────────

export async function getJob(
  jobId: bigint,
  contractAddress: `0x${string}`
): Promise<{
  posterId: bigint;
  workerId: bigint;
  specURI: string;
  budget: bigint;
  minScore: bigint;
  termsHash: `0x${string}`;
  escrowed: bigint;
  deliveryBlock: bigint;
  status: number;
}> {
  const job = await publicClient.readContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "getJob",
    args: [jobId],
  });

  return {
    posterId: job.posterId,
    workerId: job.workerId,
    specURI: job.specURI,
    budget: job.budget,
    minScore: job.minScore,
    termsHash: job.termsHash,
    escrowed: job.escrowed,
    deliveryBlock: job.deliveryBlock,
    status: job.status,
  };
}

/**
 * Budget-scaled payment limit: linearly interpolates between minBudget and
 * maxBudget based on the agent's oracle reputation score.
 * Absorbed from anet BudgetManager.getPaymentLimit pattern.
 */
export async function getPaymentLimit(
  agentId: bigint,
  minBudget: bigint,
  maxBudget: bigint,
  contractAddress: `0x${string}`
): Promise<bigint> {
  const limit = await publicClient.readContract({
    address: contractAddress,
    abi: JOB_MARKET_ABI,
    functionName: "getPaymentLimit",
    args: [agentId, minBudget, maxBudget],
  });
  return limit;
}
