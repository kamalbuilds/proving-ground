/**
 * x402 micropayment client — 402 challenge → EIP-3009 TransferWithAuthorization.
 *
 * Flow:
 *   1. Agent makes a request; server returns HTTP 402 with x402 challenge.
 *   2. Agent builds an EIP-3009 `TransferWithAuthorization` payload signed by
 *      the agentWallet.
 *   3. Agent retries the request with the signed payload in the `X-Payment` header.
 *
 * Uses CAIP-2 `eip155:5003` network identifier for Mantle Sepolia (x402 v2 format).
 *
 * Attribution:
 *   x402 challenge-response flow absorbed from murrlincoln/anet
 *   src/core/payments/client.ts and cross-validated against
 *   agent0lab/agent0-ts src/core/x402-payment.ts (both MIT).
 */

import {
  type WalletClient,
  type Account,
} from "viem";
import { walletClient, agentAccount, publicClient } from "./client.js";
import { mantleSepolia } from "./config.js";

// ─── Minimal EIP-712 token metadata ABI (for EIP-3009 domain) ──────────────────

const TOKEN_META_ABI = [
  { type: "function", name: "name", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "version", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
] as const;

// ─── EIP-3009 typed-data definition ───────────────────────────────────────────

/**
 * EIP-3009 TransferWithAuthorization typed-data struct. Signed via signTypedData
 * so the signature is over the raw EIP-712 digest the token's verifier recovers
 * against (no EIP-191 personal_sign prefix, no abi.encode padding bugs).
 */
const EIP3009_TYPES = {
  TransferWithAuthorization: [
    { name: "from", type: "address" },
    { name: "to", type: "address" },
    { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" },
    { name: "validBefore", type: "uint256" },
    { name: "nonce", type: "bytes32" },
  ],
} as const;

// ─── Types ────────────────────────────────────────────────────────────────────

export interface X402Challenge {
  scheme: string;
  network: string; // "eip155:5003" for Mantle Sepolia
  maxAmountRequired: string; // in token base units as string
  resource: string;
  tokenAddress: string;
  payTo: string;
  nonce?: string;
  /** Optional EIP-712 domain overrides for the token (read on-chain when absent). */
  tokenName?: string;
  tokenVersion?: string;
}

export interface X402PaymentPayload {
  scheme: string;
  network: string;
  payload: {
    from: string;
    to: string;
    value: string;
    validAfter: string;
    validBefore: string;
    nonce: string;
    signature: string;
  };
}

// ─── Core client ──────────────────────────────────────────────────────────────

/**
 * Execute an x402-protected request.
 * 1. Makes the initial request.
 * 2. If 402 is returned, parses the challenge and builds a signed payment.
 * 3. Retries with the payment in the X-Payment header.
 *
 * Fails loudly if the payment fails — never silently returns partial results.
 */
export async function x402Fetch(
  url: string,
  options: RequestInit = {},
  wc: WalletClient = walletClient
): Promise<Response> {
  // First attempt — might get 402
  const firstRes = await fetch(url, options);

  if (firstRes.status !== 402) {
    return firstRes;
  }

  // Parse the 402 challenge
  const challengeHeader = firstRes.headers.get("X-Payment-Required") ?? firstRes.headers.get("WWW-Authenticate");
  if (!challengeHeader) {
    throw new Error(`[x402] 402 response with no X-Payment-Required header from ${url}`);
  }

  let challenge: X402Challenge;
  try {
    challenge = JSON.parse(challengeHeader);
  } catch {
    throw new Error(`[x402] Failed to parse payment challenge from ${url}: ${challengeHeader}`);
  }

  console.log(`[x402] 402 challenge received. network=${challenge.network}, amount=${challenge.maxAmountRequired}`);

  // Validate this is Mantle Sepolia
  if (challenge.network !== `eip155:${mantleSepolia.id}`) {
    throw new Error(
      `[x402] Unexpected network in challenge: ${challenge.network} (expected eip155:${mantleSepolia.id})`
    );
  }

  // Build and sign the EIP-3009 TransferWithAuthorization
  const payment = await buildEip3009Payment(
    challenge,
    agentAccount.address,
    wc
  );

  // Retry with the payment header
  const retryRes = await fetch(url, {
    ...options,
    headers: {
      ...(options.headers ?? {}),
      "X-Payment": JSON.stringify(payment),
    },
  });

  if (!retryRes.ok && retryRes.status !== 200) {
    const body = await retryRes.text();
    throw new Error(`[x402] Payment rejected: HTTP ${retryRes.status}: ${body}`);
  }

  console.log(`[x402] Payment accepted. resource=${challenge.resource}`);
  return retryRes;
}

// ─── EIP-3009 builder ─────────────────────────────────────────────────────────

async function buildEip3009Payment(
  challenge: X402Challenge,
  from: `0x${string}`,
  wc: WalletClient
): Promise<X402PaymentPayload> {
  const now = BigInt(Math.floor(Date.now() / 1000));
  const validAfter = 0n;
  const validBefore = now + 3600n; // valid for 1 hour

  const nonce = challenge.nonce
    ? (challenge.nonce as `0x${string}`)
    : (`0x${Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString("hex")}` as `0x${string}`);

  const to = challenge.payTo as `0x${string}`;
  const value = BigInt(challenge.maxAmountRequired);
  const tokenAddress = challenge.tokenAddress as `0x${string}`;

  // Resolve the token's EIP-712 domain. EIP-3009 lives in the token contract, so
  // the domain name/version MUST match that specific token (hardcoding "USD Coin"
  // produces a wrong domain separator for any non-USDC token and the transfer reverts).
  // Prefer challenge-supplied overrides, then read name()/version() on-chain.
  const { tokenName, tokenVersion } = await resolveTokenDomain(
    tokenAddress,
    challenge.tokenName,
    challenge.tokenVersion
  );

  const signature = await wc.signTypedData({
    account: wc.account as Account,
    domain: {
      name: tokenName,
      version: tokenVersion,
      chainId: BigInt(mantleSepolia.id),
      verifyingContract: tokenAddress,
    },
    types: EIP3009_TYPES,
    primaryType: "TransferWithAuthorization",
    message: {
      from,
      to,
      value,
      validAfter,
      validBefore,
      nonce: nonce as `0x${string}`,
    },
  });

  return {
    scheme: challenge.scheme ?? "eip3009",
    network: challenge.network,
    payload: {
      from,
      to,
      value: value.toString(),
      validAfter: validAfter.toString(),
      validBefore: validBefore.toString(),
      nonce,
      signature,
    },
  };
}

/**
 * Resolve the token's EIP-712 domain (name, version). Uses challenge overrides
 * first, then reads name()/version() from the token contract. version() is
 * optional on many tokens, so it defaults to "1" when the call reverts.
 */
async function resolveTokenDomain(
  tokenAddress: `0x${string}`,
  nameOverride?: string,
  versionOverride?: string
): Promise<{ tokenName: string; tokenVersion: string }> {
  let tokenName = nameOverride;
  let tokenVersion = versionOverride;

  if (tokenName === undefined) {
    tokenName = (await publicClient.readContract({
      address: tokenAddress,
      abi: TOKEN_META_ABI,
      functionName: "name",
    })) as string;
  }

  if (tokenVersion === undefined) {
    try {
      tokenVersion = (await publicClient.readContract({
        address: tokenAddress,
        abi: TOKEN_META_ABI,
        functionName: "version",
      })) as string;
    } catch {
      // version() is not part of ERC-20 and is absent on many tokens; default to "1".
      tokenVersion = "1";
    }
  }

  return { tokenName, tokenVersion };
}
