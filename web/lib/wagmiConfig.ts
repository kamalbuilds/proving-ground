/**
 * Wagmi configuration for the Proving Ground frontend.
 * Only imported by the client-side WagmiProvider wrapper.
 */
"use client";

import { createConfig, http } from "wagmi";
import { mantleSepolia } from "./chain";
import { injected, walletConnect } from "wagmi/connectors";

const projectId = process.env.NEXT_PUBLIC_WALLETCONNECT_PROJECT_ID ?? "";

export const wagmiConfig = createConfig({
  chains: [mantleSepolia],
  transports: {
    [mantleSepolia.id]: http("https://rpc.sepolia.mantle.xyz"),
  },
  connectors: [
    injected(),
    ...(projectId
      ? [walletConnect({ projectId })]
      : []),
  ],
});
