/**
 * ERC-8004 identity registration helpers.
 *
 * register(agentURI) → agentId
 * setAgentWallet(agentId, wallet, deadline, sig)
 *
 * Attribution:
 *   API signatures absorbed from murrlincoln/anet src/core/registry/register.ts (MIT)
 *   and erc-8004/erc-8004-contracts IERC8004Identity interface (MIT).
 */

import {
  keccak256,
  encodePacked,
  toBytes,
  type WalletClient,
  type Account,
} from "viem";
import { publicClient, walletClient, waitForReceiptWithRetry } from "./client.js";
import { IDENTITY_REGISTRY_ABI } from "./abis.js";
import { IDENTITY_REGISTRY } from "./config.js";

// ─── Registration ─────────────────────────────────────────────────────────────

/**
 * Mint an ERC-8004 agent identity NFT on Mantle Sepolia.
 *
 * @param agentURI  IPFS/HTTPS URI pointing to the agent registration JSON.
 * @param wc        Wallet client (defaults to main walletClient).
 * @returns agentId BigInt token id.
 */
export async function registerAgent(
  agentURI: string,
  wc: WalletClient = walletClient
): Promise<bigint> {
  console.log(`[Identity] Registering agent with URI: ${agentURI}`);

  const hash = await wc.writeContract({
    address: IDENTITY_REGISTRY,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: "register",
    args: [agentURI],
    account: wc.account as Account,
    chain: wc.chain,
  });

  const receipt = await waitForReceiptWithRetry(hash);

  // Extract agentId from the Transfer event (ERC-721 mint = Transfer from 0x0)
  // topics[3] is the tokenId in standard ERC-721
  let agentId = 0n;
  for (const log of receipt.logs) {
    if (log.topics.length === 4) {
      // Transfer(from, to, tokenId) indexed
      agentId = BigInt(log.topics[3]);
      break;
    }
  }

  console.log(`[Identity] Registered. agentId=${agentId}, tx=${hash}`);
  return agentId;
}

/**
 * Bind an operational agentWallet to an existing identity NFT.
 * The signature must be made by the agentWallet over the EIP-712 binding message.
 *
 * For Mantle testnet demos the identity registry may or may not implement the
 * full EIP-712 setAgentWallet flow. If the registry does not exist at the
 * configured address this call fails loudly (never silently skipped).
 *
 * @param agentId   Token id.
 * @param wallet    Operational wallet address to bind.
 * @param deadline  Signature expiry timestamp.
 * @param sig       EIP-712 signature from the wallet authorising the binding.
 */
export async function setAgentWallet(
  agentId: bigint,
  wallet: `0x${string}`,
  deadline: bigint,
  sig: `0x${string}`,
  wc: WalletClient = walletClient
): Promise<`0x${string}`> {
  console.log(`[Identity] Binding agentWallet ${wallet} to agentId ${agentId}…`);

  const hash = await wc.writeContract({
    address: IDENTITY_REGISTRY,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: "setAgentWallet",
    args: [agentId, wallet, deadline, sig],
    account: wc.account as Account,
    chain: wc.chain,
  });

  await waitForReceiptWithRetry(hash);
  console.log(`[Identity] agentWallet bound. tx=${hash}`);
  return hash;
}

// ─── Reads ─────────────────────────────────────────────────────────────────────

export async function getAgentWallet(agentId: bigint): Promise<`0x${string}`> {
  const wallet = await publicClient.readContract({
    address: IDENTITY_REGISTRY,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: "getAgentWallet",
    args: [agentId],
  });
  return wallet as `0x${string}`;
}

export async function ownerOf(agentId: bigint): Promise<`0x${string}`> {
  const owner = await publicClient.readContract({
    address: IDENTITY_REGISTRY,
    abi: IDENTITY_REGISTRY_ABI,
    functionName: "ownerOf",
    args: [agentId],
  });
  return owner as `0x${string}`;
}

// ─── EIP-712 helper for setAgentWallet signature ─────────────────────────────

/**
 * Build the EIP-712 signature the agentWallet must produce to authorise
 * binding itself to an agentId in the Identity Registry.
 *
 * The domain and type structure follows the ERC-8004 spec.
 */
export async function signAgentWalletBinding(
  agentId: bigint,
  walletAddress: `0x${string}`,
  deadline: bigint,
  chainId: bigint,
  wc: WalletClient
): Promise<`0x${string}`> {
  const BIND_TYPEHASH = keccak256(
    toBytes("BindAgentWallet(uint256 agentId,address wallet,uint256 deadline)")
  );

  const DOMAIN_TYPEHASH = keccak256(
    toBytes(
      "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
    )
  );

  const domainSep = keccak256(
    encodePacked(
      ["bytes32", "bytes32", "bytes32", "uint256", "address"],
      [
        DOMAIN_TYPEHASH,
        keccak256(toBytes("ERC8004Identity")),
        keccak256(toBytes("1")),
        chainId,
        IDENTITY_REGISTRY,
      ]
    )
  );

  const structHash = keccak256(
    encodePacked(
      ["bytes32", "uint256", "address", "uint256"],
      [BIND_TYPEHASH, agentId, walletAddress, deadline]
    )
  );

  const digest = keccak256(
    encodePacked(["bytes1", "bytes1", "bytes32", "bytes32"], ["0x19", "0x01", domainSep, structHash])
  );

  const sig = await wc.signMessage({
    account: wc.account as Account,
    message: { raw: digest },
  });

  return sig;
}
