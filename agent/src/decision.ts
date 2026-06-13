/**
 * Decision lifecycle: commit → EIP-712 sign → execute → reveal → score
 *
 * The Decision struct mirrors the Solidity struct in DecisionLog.sol exactly.
 * EIP-712 encoding matches the contract's DECISION_TYPEHASH and domainSeparator.
 *
 * Attribution:
 *   EIP-712 commit-reveal pattern adapted from erc-8004/erc-8004-contracts and
 *   murrlincoln/anet src/core/registry/register.ts (both MIT).
 */

import {
  encodeAbiParameters,
  keccak256,
  encodePacked,
  hexToBytes,
  toBytes,
  type WalletClient,
  type PublicClient,
  type Account,
  type Hex,
} from "viem";
import { randomBytes } from "crypto";
import { publicClient, walletClient, waitForReceiptWithRetry } from "./client.js";
import { DECISION_LOG_ABI } from "./abis.js";

// ─── Types ────────────────────────────────────────────────────────────────────

/**
 * Mirrors the Solidity Decision struct in DecisionLog.sol.
 * All fields are typed to exactly match the on-chain ABI.
 */
export interface DecisionPayload {
  agentId: bigint;
  mandateId: `0x${string}`; // bytes32
  actionType: string;
  payload: `0x${string}`; // ABI-encoded action params as bytes
  alloraInferenceId: `0x${string}`; // bytes32, 0x00...00 if not used
  modelRunId: string;
}

export interface CommitResult {
  decisionId: bigint;
  commitHash: `0x${string}`;
  salt: `0x${string}`;
  commitTxHash: `0x${string}`;
}

export interface RevealResult {
  revealTxHash: `0x${string}`;
}

// ─── EIP-712 types ────────────────────────────────────────────────────────────

const DECISION_TYPEHASH = keccak256(
  toBytes(
    "Decision(uint256 agentId,bytes32 mandateId,string actionType,bytes payload,bytes32 alloraInferenceId,string modelRunId)"
  )
);

const DOMAIN_TYPEHASH = keccak256(
  toBytes(
    "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
  )
);

/**
 * Build the EIP-712 domain separator that matches what the DecisionLog contract computes.
 */
function buildDomainSeparator(
  contractAddress: `0x${string}`,
  chainId: bigint
): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "bytes32" },
        { type: "uint256" },
        { type: "address" },
      ],
      [
        DOMAIN_TYPEHASH,
        keccak256(toBytes("ProvingGround")),
        keccak256(toBytes("1")),
        chainId,
        contractAddress,
      ]
    )
  );
}

/**
 * Compute the EIP-712 struct hash for a Decision.
 */
function decisionStructHash(d: DecisionPayload): `0x${string}` {
  return keccak256(
    encodeAbiParameters(
      [
        { type: "bytes32" }, // typehash
        { type: "uint256" }, // agentId
        { type: "bytes32" }, // mandateId
        { type: "bytes32" }, // keccak256(actionType)
        { type: "bytes32" }, // keccak256(payload)
        { type: "bytes32" }, // alloraInferenceId
        { type: "bytes32" }, // keccak256(modelRunId)
      ],
      [
        DECISION_TYPEHASH,
        d.agentId,
        d.mandateId,
        keccak256(toBytes(d.actionType)),
        keccak256(hexToBytes(d.payload)),
        d.alloraInferenceId,
        keccak256(toBytes(d.modelRunId)),
      ]
    )
  );
}

/**
 * Build the final EIP-712 digest (the bytes the agentWallet signs).
 */
export function buildDecisionDigest(
  d: DecisionPayload,
  contractAddress: `0x${string}`,
  chainId: bigint
): `0x${string}` {
  const domainSep = buildDomainSeparator(contractAddress, chainId);
  const structHash = decisionStructHash(d);
  return keccak256(encodePacked(["bytes1", "bytes1", "bytes32", "bytes32"], [
    "0x19",
    "0x01",
    domainSep,
    structHash,
  ]));
}

/**
 * Compute the commit hash: keccak256(abi.encode(decision, salt)).
 * Mirrors the Solidity: keccak256(abi.encode(decision, salt)).
 *
 * The Decision struct encoding packs all fields in order.
 */
export function computeCommitHash(d: DecisionPayload, salt: `0x${string}`): `0x${string}` {
  // abi.encode(decision, salt) — matches Solidity's keccak256(abi.encode(decision, salt))
  // The struct fields are encoded in declaration order: agentId, mandateId, actionType, payload,
  // alloraInferenceId, modelRunId, then salt.
  // For dynamic types (string, bytes) Solidity encodes the full ABI encoding (offset+data).
  return keccak256(
    encodeAbiParameters(
      [
        {
          type: "tuple",
          components: [
            { name: "agentId", type: "uint256" },
            { name: "mandateId", type: "bytes32" },
            { name: "actionType", type: "string" },
            { name: "payload", type: "bytes" },
            { name: "alloraInferenceId", type: "bytes32" },
            { name: "modelRunId", type: "string" },
          ],
        },
        { type: "bytes32" },
      ],
      [
        {
          agentId: d.agentId,
          mandateId: d.mandateId,
          actionType: d.actionType,
          payload: d.payload,
          alloraInferenceId: d.alloraInferenceId,
          modelRunId: d.modelRunId,
        },
        salt,
      ]
    )
  );
}

// ─── Decision lifecycle steps ─────────────────────────────────────────────────

/**
 * Step 2: Commit the decision hash on-chain.
 * Returns decisionId, the salt used, and the commit tx hash.
 */
export async function commitDecision(
  decision: DecisionPayload,
  contractAddress: `0x${string}`,
  wc: WalletClient = walletClient,
  pc: PublicClient = publicClient
): Promise<CommitResult> {
  const salt = `0x${randomBytes(32).toString("hex")}` as `0x${string}`;
  const commitHash = computeCommitHash(decision, salt);

  console.log(`[DecisionLog] Committing decision for agent ${decision.agentId}…`);
  console.log(`  actionType: ${decision.actionType}`);
  console.log(`  commitHash: ${commitHash}`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: DECISION_LOG_ABI,
    functionName: "commit",
    args: [decision.agentId, commitHash, decision.mandateId],
    account: wc.account as Account,
    chain: wc.chain,
  });

  const receipt = await waitForReceiptWithRetry(hash);

  // Parse the DecisionCommitted event to get the decisionId
  const logs = receipt.logs;
  let decisionId = 0n;
  for (const log of logs) {
    try {
      // The first indexed topic after the event sig is decisionId
      if (log.topics.length >= 2 && log.topics[1] !== undefined) {
        decisionId = BigInt(log.topics[1]);
        break;
      }
    } catch {
      // skip unparseable
    }
  }

  console.log(`[DecisionLog] Committed. decisionId=${decisionId}, tx=${hash}`);

  return { decisionId, commitHash, salt, commitTxHash: hash };
}

/**
 * The EIP-712 typed-data definition the DecisionLog contract verifies.
 * The `Decision` member order and types mirror DecisionLog.DECISION_TYPEHASH exactly:
 *   Decision(uint256 agentId,bytes32 mandateId,string actionType,bytes payload,
 *            bytes32 alloraInferenceId,string modelRunId)
 */
export const DECISION_EIP712_TYPES = {
  Decision: [
    { name: "agentId", type: "uint256" },
    { name: "mandateId", type: "bytes32" },
    { name: "actionType", type: "string" },
    { name: "payload", type: "bytes" },
    { name: "alloraInferenceId", type: "bytes32" },
    { name: "modelRunId", type: "string" },
  ],
} as const;

/**
 * Build the EIP-712 domain object that matches DecisionLog.domainSeparator():
 *   EIP712Domain(name="ProvingGround", version="1", chainId, verifyingContract=this).
 */
export function buildDecisionDomain(
  contractAddress: `0x${string}`,
  chainId: bigint
) {
  return {
    name: "ProvingGround",
    version: "1",
    chainId,
    verifyingContract: contractAddress,
  } as const;
}

/**
 * Step 3: EIP-712 sign the decision payload with the agentWallet.
 *
 * Uses `signTypedData` so the signature is over the raw EIP-712 digest
 * (keccak256(0x1901 || domainSeparator || structHash)) WITHOUT the EIP-191
 * personal_sign prefix. This is exactly what DecisionLog.reveal() recovers
 * against via `digest.recover(agentSig)`. Signing with `signMessage` would
 * apply the "\x19Ethereum Signed Message:\n32" prefix and the recovered
 * address would never match the agent wallet, reverting every reveal().
 *
 * Returns the signature bytes (hex).
 */
export async function signDecision(
  decision: DecisionPayload,
  contractAddress: `0x${string}`,
  chainId: bigint,
  wc: WalletClient = walletClient
): Promise<Hex> {
  const sig = await wc.signTypedData({
    account: wc.account as Account,
    domain: buildDecisionDomain(contractAddress, chainId),
    types: DECISION_EIP712_TYPES,
    primaryType: "Decision",
    message: {
      agentId: decision.agentId,
      mandateId: decision.mandateId,
      actionType: decision.actionType,
      payload: decision.payload,
      alloraInferenceId: decision.alloraInferenceId,
      modelRunId: decision.modelRunId,
    },
  });

  console.log(`[DecisionLog] EIP-712 signed. sig=${sig.slice(0, 20)}…`);
  return sig;
}

/**
 * Step 5: Reveal the decision on-chain.
 * Passes the full Decision struct, salt, EIP-712 sig, and execution txRef.
 */
export async function revealDecision(params: {
  decisionId: bigint;
  decision: DecisionPayload;
  salt: `0x${string}`;
  agentSig: Hex;
  txRef: `0x${string}`;
  agentWallet: `0x${string}`;
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<RevealResult> {
  const { decisionId, decision, salt, agentSig, txRef, agentWallet, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(`[DecisionLog] Revealing decision ${decisionId}…`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: DECISION_LOG_ABI,
    functionName: "reveal",
    args: [
      decisionId,
      {
        agentId: decision.agentId,
        mandateId: decision.mandateId,
        actionType: decision.actionType,
        payload: decision.payload,
        alloraInferenceId: decision.alloraInferenceId,
        modelRunId: decision.modelRunId,
      },
      salt,
      agentSig,
      txRef,
      agentWallet,
    ],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[DecisionLog] Revealed. tx=${hash}`);
  return { revealTxHash: hash };
}

/**
 * Step 6: Record the outcome score on-chain (resolver-gated).
 */
export async function scoreDecision(params: {
  decisionId: bigint;
  value: bigint; // int128 as bigint
  decimals: number;
  outcomeRef: `0x${string}`;
  contractAddress: `0x${string}`;
  wc?: WalletClient;
}): Promise<`0x${string}`> {
  const { decisionId, value, decimals, outcomeRef, contractAddress } = params;
  const wc = params.wc ?? walletClient;

  console.log(`[DecisionLog] Scoring decision ${decisionId} with value=${value}…`);

  const hash = await wc.writeContract({
    address: contractAddress,
    abi: DECISION_LOG_ABI,
    functionName: "score",
    args: [decisionId, value, decimals, outcomeRef],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[DecisionLog] Scored. tx=${hash}`);
  return hash;
}
