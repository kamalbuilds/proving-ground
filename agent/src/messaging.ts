/**
 * XMTP agent-to-agent messaging for ACP negotiation.
 *
 * During the negotiation phase, agents exchange terms over XMTP.
 * The agreed terms document is then hashed and committed on-chain via
 * AgentJobMarket.commitBid(), binding the off-chain negotiation to the
 * on-chain record.
 *
 * Attribution: messaging patterns absorbed from murrlincoln/anet
 * src/core/messaging/* (MIT).
 */

import { Client, type XmtpEnv } from "@xmtp/xmtp-js";
import { createWalletClient, http } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { mantleSepolia, XMTP_ENV } from "./config.js";

let xmtpClient: Client | null = null;

/**
 * Initialise an XMTP client from a private key.
 * The client uses the dev environment by default; set XMTP_ENV=production for mainnet.
 */
export async function initXmtp(privateKey: `0x${string}`): Promise<Client> {
  if (xmtpClient) return xmtpClient;

  const account = privateKeyToAccount(privateKey);

  // XMTP requires an ethers-compatible signer; we wrap the viem wallet
  const viemWallet = createWalletClient({
    account,
    chain: mantleSepolia,
    transport: http(mantleSepolia.rpcUrls.default.http[0]),
  });

  // XMTP JS SDK v13 accepts a viem-compatible signer
  const signer = {
    getAddress: async () => account.address,
    signMessage: async (message: string | Uint8Array) => {
      const raw = typeof message === "string" ? message : Buffer.from(message).toString("hex");
      return viemWallet.signMessage({
        account,
        message: raw,
      });
    },
  };

  xmtpClient = await Client.create(signer, { env: XMTP_ENV as XmtpEnv });
  console.log(`[XMTP] Client initialised for ${account.address} on env=${XMTP_ENV}`);
  return xmtpClient;
}

/**
 * Send a negotiation message to another agent's wallet address.
 * Returns the XMTP conversation for further back-and-forth.
 */
export async function sendNegotiationMessage(
  client: Client,
  toAddress: string,
  message: string
): Promise<void> {
  const canMessage = await client.canMessage(toAddress);
  if (!canMessage) {
    throw new Error(
      `[XMTP] Address ${toAddress} is not on the XMTP network. They must initialise an XMTP client first.`
    );
  }

  const conversation = await client.conversations.newConversation(toAddress);
  await conversation.send(message);
  console.log(`[XMTP] Sent negotiation message to ${toAddress}`);
}

/**
 * Listen for incoming negotiation messages and invoke a handler.
 * Returns an unsubscribe function.
 */
export async function listenForMessages(
  client: Client,
  handler: (from: string, message: string) => Promise<string | null>
): Promise<() => void> {
  let active = true;

  (async () => {
    for await (const message of await client.conversations.streamAllMessages()) {
      if (!active) break;
      if (message.senderAddress === client.address) continue; // skip own messages

      try {
        const reply = await handler(message.senderAddress, message.content as string);
        if (reply) {
          const conv = await client.conversations.newConversation(message.senderAddress);
          await conv.send(reply);
        }
      } catch (err: unknown) {
        console.error("[XMTP] Handler error:", err);
      }
    }
  })().catch((err) => {
    if (active) console.error("[XMTP] Stream error:", err);
  });

  return () => {
    active = false;
  };
}

/**
 * Build a standard ACP negotiation terms document.
 * This is the document whose keccak256 hash gets committed on-chain.
 */
export function buildTermsDocument(params: {
  jobId: bigint;
  posterId: bigint;
  workerId: bigint;
  specURI: string;
  budget: bigint;
  deliveryDeadlineBlocks: number;
}): string {
  return JSON.stringify({
    version: "1",
    jobId: params.jobId.toString(),
    posterId: params.posterId.toString(),
    workerId: params.workerId.toString(),
    specURI: params.specURI,
    budget: params.budget.toString(),
    deliveryDeadlineBlocks: params.deliveryDeadlineBlocks,
    timestamp: Math.floor(Date.now() / 1000),
  });
}
