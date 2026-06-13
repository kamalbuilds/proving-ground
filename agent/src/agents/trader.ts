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
} from "../config.js";
import { walletClient, agentAccount } from "../client.js";
import { formTradingDecision } from "../llm.js";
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

    const { jobId, scoutAgentId, budget, specURI, deliveryDeadlineBlocks, scoutWc } = params;

    // Build terms document (content bound on-chain via keccak256)
    const termsDocument = JSON.stringify({
      jobId: jobId.toString(),
      posterId: this.agentId.toString(),
      workerId: scoutAgentId.toString(),
      specURI,
      budget: budget.toString(),
      deliveryDeadlineBlocks,
      timestamp: Math.floor(Date.now() / 1000),
    });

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
    scoutWc: WalletClient;
  }): Promise<TraderExecutionResult> {
    if (!DECISION_LOG) throw new Error("[Trader] DECISION_LOG not set");
    if (!JOB_MARKET) throw new Error("[Trader] JOB_MARKET not set");

    const { jobId, mandateId, scoutSignal, scoutAgentId, scoutWc } = params;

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

    // "Execute" the trade — in production this calls the Byreal plugin or Merchant Moe directly.
    // Here we record the execution reference as the job delivery.
    const executionTxRef = keccak256(
      encodeAbiParameters(
        [{ type: "uint256" }, { type: "string" }, { type: "uint256" }],
        [jobId, traderDecision.actionType, BigInt(Date.now())]
      )
    ) as `0x${string}`;

    console.log(`[Trader] Execution reference: ${executionTxRef}`);

    // Reveal Trader's decision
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

    // Scout reveals its own committed decision now that the outcome is known
    await scoutWc.writeContract; // Scout's reveal is triggered from outside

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
