/**
 * Scout Agent — research and signal agent.
 *
 * Scout's mission: pull Allora inference data, form a trading signal via
 * OpenRouter LLM, EIP-712-sign the decision, commit-reveal it to the
 * DecisionLog, and return the signal to Trader for execution.
 *
 * Full decision lifecycle: decide → commit → sign → execute → reveal
 * Every step is real: real LLM call, real on-chain commit, real signature.
 */

import { createWalletClient, http, keccak256, toBytes, toHex, type WalletClient } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mantleSepolia, AGENT_PRIVATE_KEY, DECISION_LOG, ALLORA_API_KEY } from "../config.js";
import { walletClient, agentAccount, publicClient } from "../client.js";
import { formResearchSignal } from "../llm.js";
import { fetchAlloraInference, inferenceIdToBytes32 } from "../allora.js";
import {
  commitDecision,
  signDecision,
  revealDecision,
  type DecisionPayload,
} from "../decision.js";
import { encodeAbiParameters } from "viem";

export interface ScoutSignal {
  signal: "BUY" | "SELL" | "HOLD";
  confidence: number;
  recommendation: string;
  decisionId: bigint;
  alloraInferenceId: string;
  decisionPayload: DecisionPayload;
  salt: `0x${string}`;
  agentSig: `0x${string}`;
  commitTxHash: `0x${string}`;
}

export class ScoutAgent {
  private agentId: bigint;
  private wc: WalletClient;
  private modelRunId: string;

  constructor(agentId: bigint, wc: WalletClient = walletClient) {
    this.agentId = agentId;
    this.wc = wc;
    this.modelRunId = `scout-run-${Date.now()}`;
    console.log(`[Scout] Initialised. agentId=${agentId}, wallet=${wc.account?.address}`);
  }

  /**
   * Full decision cycle: research → commit → sign → return signal for execution.
   *
   * @param topic      Research topic (e.g. "WMNT/USDC price direction")
   * @param mandateId  Job mandate context (bytes32)
   * @param alloraTopicId  Allora topic id (0 = skip Allora)
   */
  async researchAndCommit(params: {
    topic: string;
    mandateId: `0x${string}`;
    alloraTopicId?: number;
  }): Promise<ScoutSignal> {
    const { topic, mandateId, alloraTopicId } = params;

    if (!DECISION_LOG) {
      throw new Error(
        "[Scout] DECISION_LOG contract address not set. Deploy contracts first and set DECISION_LOG in .env"
      );
    }

    console.log(`\n[Scout] Starting research cycle for topic: ${topic}`);

    // 1. Fetch Allora inference (if configured)
    let alloraData: string | undefined;
    let alloraInferenceId = "0x" + "00".repeat(32);

    if (alloraTopicId && ALLORA_API_KEY) {
      try {
        const inference = await fetchAlloraInference(alloraTopicId);
        alloraData = `Allora inference: ${inference.value} (confidence=${inference.confidence})`;
        alloraInferenceId = inferenceIdToBytes32(inference.inferenceId);
        console.log(`[Scout] Allora inference: ${inference.value}, id=${inference.inferenceId}`);
      } catch (err: unknown) {
        console.warn(`[Scout] Allora inference failed (non-fatal): ${err}`);
      }
    }

    // 2. Form signal via LLM (OpenRouter)
    const { signal, confidence, recommendation } = await formResearchSignal({
      agentName: "Scout",
      topic,
      alloraData,
    });

    console.log(`[Scout] LLM signal: ${signal} (confidence=${confidence})`);
    console.log(`  Recommendation: ${recommendation}`);

    // 3. Build the Decision payload
    const actionPayload = encodeAbiParameters(
      [
        { type: "string" },
        { type: "string" },
        { type: "uint256" },
      ],
      [signal, recommendation, BigInt(Math.round(confidence * 1e18))]
    );

    const decision: DecisionPayload = {
      agentId: this.agentId,
      mandateId,
      actionType: "research_signal",
      payload: actionPayload,
      alloraInferenceId: alloraInferenceId as `0x${string}`,
      modelRunId: this.modelRunId,
    };

    // 4. Commit the decision hash on-chain (hides intent until reveal)
    const { decisionId, salt, commitTxHash } = await commitDecision(
      decision,
      DECISION_LOG as `0x${string}`,
      this.wc
    );

    // 5. EIP-712 sign the decision
    const chainId = BigInt(mantleSepolia.id);
    const agentSig = await signDecision(decision, DECISION_LOG as `0x${string}`, chainId, this.wc);

    return {
      signal: signal as "BUY" | "SELL" | "HOLD",
      confidence,
      recommendation,
      decisionId,
      alloraInferenceId: alloraInferenceId,
      decisionPayload: decision,
      salt,
      agentSig,
      commitTxHash,
    };
  }

  /**
   * Reveal the committed decision after execution.
   * txRef is the execution transaction hash (or bytes32 delivery ref).
   */
  async revealResearch(
    scoutSignal: ScoutSignal,
    txRef: `0x${string}`
  ): Promise<`0x${string}`> {
    if (!DECISION_LOG) throw new Error("[Scout] DECISION_LOG not set");

    const { revealTxHash } = await revealDecision({
      decisionId: scoutSignal.decisionId,
      decision: scoutSignal.decisionPayload,
      salt: scoutSignal.salt,
      agentSig: scoutSignal.agentSig,
      txRef,
      agentWallet: this.wc.account?.address as `0x${string}`,
      contractAddress: DECISION_LOG as `0x${string}`,
      wc: this.wc,
    });

    return revealTxHash;
  }
}
