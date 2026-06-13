/**
 * Trader Agent — execution agent.
 *
 * Trader posts a job on the ACP market, receives Scout's signal,
 * executes the trade (Byreal/Merchant Moe), commit-reveals its own decision,
 * pays Scout via x402 from escrow, and evaluates the job outcome.
 *
 * Full ACP loop:
 *   1. postJob on AgentJobMarket
 *   2. receive Scout's XMTP negotiation
 *   3. commitBid (terms committed on-chain)
 *   4. fund escrow
 *   5. Scout delivers signal → Trader executes trade
 *   6. Trader commit-reveals its own execution decision
 *   7. evaluate → escrow released → DecisionLog scored
 */

import {
  createWalletClient,
  http,
  keccak256,
  toBytes,
  encodeAbiParameters,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  mantleSepolia,
  DECISION_LOG,
  JOB_MARKET,
  REPUTATION_ORACLE,
  SWAP_TOKEN_IN,
  SWAP_TOKEN_OUT,
  SWAP_AMOUNT_IN,
  MERCHANT_MOE_ROUTER,
} from "../config.js";
import { walletClient, agentAccount } from "../client.js";
import { formTradingDecision } from "../llm.js";
import { mantleSwap } from "../byreal-mantle-plugin.js";
import { ScoutAgent } from "./scout.js";
import { XMTP_ENABLED, AGENT_B_PRIVATE_KEY } from "../config.js";
import { initXmtp, sendNegotiationMessage, buildTermsDocument } from "../messaging.js";
import {
  commitDecision,
  signDecision,
  revealDecision,
  scoreDecision,
  type DecisionPayload,
} from "../decision.js";
import {
  postJob,
  commitBid,
  fundEscrow,
  deliverWork,
  evaluateJob,
  getJob,
  JobStatus,
} from "../jobmarket.js";
import type { ScoutSignal } from "./scout.js";

export interface TraderExecutionResult {
  jobId: bigint;
  decisionId: bigint;
  executionTxRef: `0x${string}`;
  revealTxHash: `0x${string}`;
  evaluateTxHash: `0x${string}`;
}

export class TraderAgent {
  private agentId: bigint;
  private wc: WalletClient;
  private modelRunId: string;

  constructor(agentId: bigint, wc: WalletClient = walletClient) {
    this.agentId = agentId;
    this.wc = wc;
    this.modelRunId = `trader-run-${Date.now()}`;
    console.log(`[Trader] Initialised. agentId=${agentId}, wallet=${wc.account?.address}`);
  }

  /**
   * Step 1: Post a job on the ACP market (Request phase).
   */
  async postSignalRequest(params: {
    specURI: string;
    budget: bigint;
    minScoreRequired: bigint;
  }): Promise<{ jobId: bigint; mandateId: `0x${string}` }> {
    if (!JOB_MARKET) {
      throw new Error(
        "[Trader] JOB_MARKET contract address not set. Deploy contracts first and set JOB_MARKET in .env"
      );
    }

    const { specURI, budget, minScoreRequired } = params;

    const { jobId } = await postJob({
      posterId: this.agentId,
      specURI,
      budget,
      minScore: minScoreRequired,
      contractAddress: JOB_MARKET as `0x${string}`,
      wc: this.wc,
    });

    // mandateId = keccak256(jobId) used to tie decisions to this job
    const mandateId = keccak256(
      encodeAbiParameters([{ type: "uint256" }], [jobId])
    ) as `0x${string}`;

    console.log(`[Trader] Job posted. jobId=${jobId}, mandateId=${mandateId}`);
    return { jobId, mandateId };
  }

  /**
   * Steps 2-4: Accept Scout's bid, commit terms, fund escrow (Negotiation + Transaction).
   */
  async acceptBidAndFund(params: {
    jobId: bigint;
    scoutAgentId: bigint;
    scoutWalletAddress: `0x${string}`;
    budget: bigint;
    specURI: string;
    deliveryDeadlineBlocks: number;
    scoutWc: WalletClient; // Scout signs the commitBid
  }): Promise<{ termsHash: `0x${string}` }> {
    if (!JOB_MARKET) throw new Error("[Trader] JOB_MARKET not set");

    const { jobId, scoutAgentId, scoutWalletAddress, budget, specURI, deliveryDeadlineBlocks, scoutWc } = params;

    // Build the canonical ACP terms document. Its keccak256 hash is what binds
    // the off-chain negotiation to the on-chain commitBid record.
    const termsDocument = buildTermsDocument({
      jobId,
      posterId: this.agentId,
      workerId: scoutAgentId,
      specURI,
      budget,
      deliveryDeadlineBlocks,
    });

    // Negotiation phase: when XMTP is enabled, exchange the terms document over
    // XMTP before committing its hash, so the on-chain record is bound to a real
    // agent-to-agent message. Both agents must be reachable on the XMTP network.
    if (XMTP_ENABLED && AGENT_B_PRIVATE_KEY) {
      try {
        const xmtp = await initXmtp(AGENT_B_PRIVATE_KEY);
        await sendNegotiationMessage(xmtp, scoutWalletAddress, termsDocument);
        console.log(`[Trader] Terms negotiated over XMTP with ${scoutWalletAddress}`);
      } catch (err) {
        console.error("[Trader] XMTP negotiation failed:", err);
        throw err;
      }
    }

    // Scout commits the bid (reputation-gated)
    const { termsHash } = await commitBid({
      jobId,
      bidderId: scoutAgentId,
      termsDocument,
      contractAddress: JOB_MARKET as `0x${string}`,
      wc: scoutWc, // Scout signs
    });

    // Trader funds escrow
    await fundEscrow({
      jobId,
      amount: budget,
      contractAddress: JOB_MARKET as `0x${string}`,
      wc: this.wc,
    });

    console.log(`[Trader] Escrow funded for jobId=${jobId}`);
    return { termsHash };
  }

  /**
   * Step 5-7: Execute trade based on Scout's signal, commit-reveal own decision,
   * deliver work, evaluate job, score DecisionLog entries.
   */
  async executeAndEvaluate(params: {
    jobId: bigint;
    mandateId: `0x${string}`;
    scoutSignal: ScoutSignal;
    scoutAgentId: bigint;
    scout: ScoutAgent;
    scoutWc: WalletClient;
  }): Promise<TraderExecutionResult> {
    if (!DECISION_LOG) throw new Error("[Trader] DECISION_LOG not set");
    if (!JOB_MARKET) throw new Error("[Trader] JOB_MARKET not set");

    const { jobId, mandateId, scoutSignal, scoutAgentId, scout, scoutWc } = params;

    // Form Trader's execution decision via LLM
    const traderDecision = await formTradingDecision({
      agentName: "Trader",
      task: `Execute a ${scoutSignal.signal} based on Scout's signal: ${scoutSignal.recommendation}`,
      alloraSignal:
        scoutSignal.alloraInferenceId !== "0x" + "00".repeat(32)
          ? `Allora inference recorded at ${scoutSignal.alloraInferenceId}`
          : undefined,
    });

    console.log(`[Trader] LLM decision: ${traderDecision.actionType} (confidence=${traderDecision.confidence})`);

    // Encode the execution payload
    const execPayload = encodeAbiParameters(
      [{ type: "string" }, { type: "string" }, { type: "string" }],
      [
        traderDecision.actionType,
        traderDecision.reasoning,
        JSON.stringify(traderDecision.params),
      ]
    );

    const decision: DecisionPayload = {
      agentId: this.agentId,
      mandateId,
      actionType: traderDecision.actionType,
      payload: execPayload,
      alloraInferenceId: scoutSignal.alloraInferenceId as `0x${string}`,
      modelRunId: this.modelRunId,
    };

    // Commit execution decision
    const { decisionId, salt, commitTxHash } = await commitDecision(
      decision,
      DECISION_LOG as `0x${string}`,
      this.wc
    );

    // EIP-712 sign the decision
    const chainId = BigInt(mantleSepolia.id);
    const agentSig = await signDecision(decision, DECISION_LOG as `0x${string}`, chainId, this.wc);

    // Execute the trade. When a DEX venue is configured (router + token pair),
    // run a real on-chain swap and anchor the decision to its tx hash. Otherwise
    // anchor to the on-chain commit tx so the reference is a real, resolvable
    // transaction rather than a fabricated local hash.
    let executionTxRef: `0x${string}`;
    if (
      MERCHANT_MOE_ROUTER &&
      SWAP_TOKEN_IN &&
      SWAP_TOKEN_OUT &&
      SWAP_AMOUNT_IN !== undefined &&
      traderDecision.actionType !== "HOLD"
    ) {
      console.log(
        `[Trader] Executing real DEX swap on Merchant Moe: ${SWAP_AMOUNT_IN} ${SWAP_TOKEN_IN} -> ${SWAP_TOKEN_OUT}`
      );
      const swap = await mantleSwap({
        tokenIn: SWAP_TOKEN_IN,
        tokenOut: SWAP_TOKEN_OUT,
        amountIn: SWAP_AMOUNT_IN,
        wc: this.wc,
      });
      executionTxRef = swap.txHash;
      console.log(`[Trader] Swap tx (executionTxRef): ${executionTxRef}`);
    } else {
      // No DEX venue configured for this run: anchor to the commit tx so the
      // executionTxRef resolves on-chain. This is NOT a swap and is logged as such.
      executionTxRef = commitTxHash;
      console.log(
        `[Trader] No DEX swap configured (set MERCHANT_MOE_ROUTER + SWAP_TOKEN_IN/OUT/AMOUNT_IN). ` +
          `Anchoring executionTxRef to commit tx ${executionTxRef}.`
      );
    }

    // Reveal Trader's decision (after execution, restoring commit->sign->execute->reveal order)
    const { revealTxHash } = await revealDecision({
      decisionId,
      decision,
      salt,
      agentSig,
      txRef: executionTxRef,
      agentWallet: this.wc.account?.address as `0x${string}`,
      contractAddress: DECISION_LOG as `0x${string}`,
      wc: this.wc,
    });

    // Scout reveals its own committed research decision now that the outcome is
    // known, BEFORE deliver/evaluate, so scoring always follows a real reveal.
    console.log("[Trader] Triggering Scout reveal before delivery…");
    await scout.revealResearch(scoutSignal, executionTxRef);

    // Worker (Scout) delivers the work
    await deliverWork({
      jobId,
      deliveryRef: executionTxRef,
      contractAddress: JOB_MARKET as `0x${string}`,
      wc: scoutWc, // Scout delivers
    });

    // Evaluate job outcome and release escrow to Scout
    const scoreValue = BigInt(Math.round(scoutSignal.confidence * 8e17)); // 0-0.8e18 range
    const evaluateTxHash = await evaluateJob({
      jobId,
      decisionId,
      scoreValue,
      contractAddress: JOB_MARKET as `0x${string}`,
      wc: this.wc,
    });

    // Score Scout's decision in the DecisionLog
    await scoreDecision({
      decisionId: scoutSignal.decisionId,
      value: scoreValue,
      decimals: 18,
      outcomeRef: executionTxRef,
      contractAddress: DECISION_LOG as `0x${string}`,
      wc: this.wc,
    });

    console.log(`[Trader] Full ACP loop complete. jobId=${jobId}, decisionId=${decisionId}`);

    return {
      jobId,
      decisionId,
      executionTxRef,
      revealTxHash,
      evaluateTxHash,
    };
  }
}
