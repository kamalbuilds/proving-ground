/**
 * Live EIP-712 sign/recover parity test.
 *
 * This is the regression guard for the #1 demo-killing bug: the TypeScript signer
 * and the on-chain DecisionLog.reveal() recover path MUST agree. It exercises the
 * REAL runtime signing path (`signDecision` -> viem `signTypedData`) against a real
 * deployed DecisionLog on a local anvil chain, NOT just the in-Solidity vm.sign helper.
 *
 * Flow:
 *   1. Spawn anvil (local EVM, chainId 5003 to match Mantle Sepolia domain).
 *   2. Deploy DecisionLog from the compiled Foundry artifact.
 *   3. Compute the commit hash and commit() on-chain.
 *   4. Sign the Decision with the production `signDecision` (signTypedData).
 *   5. reveal() on-chain. If the signer/recover encodings disagree, reveal reverts
 *      with "DecisionLog: wrong signer" and this test fails.
 *   6. Assert the on-chain record shows the decision was revealed.
 *
 * Run with:  node --import tsx/esm --test test/eip712-reveal.test.ts
 */

import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import {
  createPublicClient,
  createWalletClient,
  http,
  keccak256,
  encodeAbiParameters,
  toBytes,
  defineChain,
  type Hex,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";
import {
  signDecision,
  computeCommitHash,
  type DecisionPayload,
} from "../src/decision.js";

// anvil's first well-known funded dev account (public test key, not a secret).
const TEST_PK =
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80" as Hex;
const RPC_URL = "http://127.0.0.1:8545";
// anvil's default chain id. The DecisionLog domain uses block.chainid, so the TS
// signer must sign with the SAME id the node reports, set consistently below.
const CHAIN_ID = 31337;

const localChain = defineChain({
  id: CHAIN_ID,
  name: "anvil-local",
  nativeCurrency: { name: "Ether", symbol: "ETH", decimals: 18 },
  rpcUrls: { default: { http: [RPC_URL] } },
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const artifactPath = resolve(
  __dirname,
  "../../contracts/out/DecisionLog.sol/DecisionLog.json"
);

let anvil: ChildProcess;

async function waitForRpc(timeoutMs = 15_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(RPC_URL, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "eth_chainId", params: [] }),
      });
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error("anvil did not start within timeout");
}

before(async () => {
  anvil = spawn(
    "anvil",
    ["--chain-id", String(CHAIN_ID), "--port", "8545"],
    { stdio: "ignore" }
  );
  await waitForRpc();
});

after(() => {
  if (anvil && !anvil.killed) anvil.kill("SIGKILL");
});

test("TS signTypedData signature is accepted by on-chain DecisionLog.reveal", async () => {
  const account = privateKeyToAccount(TEST_PK);
  const publicClient = createPublicClient({ chain: localChain, transport: http(RPC_URL) });
  const walletClient = createWalletClient({ account, chain: localChain, transport: http(RPC_URL) });

  const artifact = JSON.parse(readFileSync(artifactPath, "utf-8")) as {
    abi: unknown[];
    bytecode: { object: Hex };
  };
  const abi = artifact.abi as any;

  // 1. Deploy DecisionLog (no identity registry bound -> falls back to supplied wallet).
  const deployHash = await walletClient.deployContract({
    abi,
    bytecode: artifact.bytecode.object,
    account,
    chain: localChain,
  });
  const deployRcpt = await publicClient.waitForTransactionReceipt({ hash: deployHash });
  const decisionLog = deployRcpt.contractAddress!;
  assert.ok(decisionLog, "DecisionLog deployed");

  // 2. Build the decision and commit hash exactly as the runtime does.
  const decision: DecisionPayload = {
    agentId: 1n,
    mandateId: keccak256(toBytes("mandate-parity")),
    actionType: "research_signal",
    payload: encodeAbiParameters([{ type: "string" }], ["BUY WMNT"]),
    alloraInferenceId: ("0x" + "00".repeat(32)) as Hex,
    modelRunId: "parity-run-1",
  };
  const salt = keccak256(toBytes("parity-salt")) as Hex;
  const commitHash = computeCommitHash(decision, salt);

  // 3. commit() on-chain.
  const commitTx = await walletClient.writeContract({
    address: decisionLog,
    abi,
    functionName: "commit",
    args: [decision.agentId, commitHash, decision.mandateId],
    account,
    chain: localChain,
  });
  const commitRcpt = await publicClient.waitForTransactionReceipt({ hash: commitTx });
  const decisionId = BigInt(commitRcpt.logs[0].topics[1]!);
  assert.equal(decisionId, 1n);

  // 4. Sign via the PRODUCTION runtime path (signTypedData).
  const sig = await signDecision(decision, decisionLog, BigInt(CHAIN_ID), walletClient);

  // 5. reveal() on-chain: reverts with "wrong signer" if encodings disagree.
  const revealTx = await walletClient.writeContract({
    address: decisionLog,
    abi,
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
      sig,
      keccak256(toBytes("exec-ref")),
      account.address,
    ],
    account,
    chain: localChain,
  });
  const revealRcpt = await publicClient.waitForTransactionReceipt({ hash: revealTx });
  assert.equal(revealRcpt.status, "success", "reveal tx must succeed");

  // 6. Confirm the on-chain record was revealed.
  const [meta] = (await publicClient.readContract({
    address: decisionLog,
    abi,
    functionName: "getDecision",
    args: [decisionId],
  })) as [{ revealBlock: bigint }, bigint];
  assert.ok(meta.revealBlock > 0n, "decision must be marked revealed on-chain");
});
