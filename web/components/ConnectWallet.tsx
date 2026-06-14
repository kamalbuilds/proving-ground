"use client";

import { useAccount, useConnect, useDisconnect } from "wagmi";
import { shortenHex } from "@/lib/format";

export function ConnectWallet() {
  const { address, isConnected } = useAccount();
  const { connect, connectors, isPending } = useConnect();
  const { disconnect } = useDisconnect();

  if (isConnected && address) {
    return (
      <div style={{ display: "flex", alignItems: "center", gap: "12px" }}>
        <span
          style={{
            fontFamily: "'Space Mono', monospace",
            fontSize: "12px",
            color: "#9ca3af",
            background: "#131820",
            border: "1px solid #1a2235",
            borderRadius: "6px",
            padding: "4px 10px",
          }}
        >
          {shortenHex(address)}
        </span>
        <button
          onClick={() => disconnect()}
          style={{
            padding: "6px 12px",
            background: "transparent",
            border: "1px solid #243048",
            borderRadius: "6px",
            color: "#9ca3af",
            fontSize: "12px",
            cursor: "pointer",
            fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            fontWeight: 500,
          }}
        >
          Disconnect
        </button>
      </div>
    );
  }

  const injectedConnector = connectors.find((c) => c.id === "injected");

  return (
    <button
      onClick={() => injectedConnector && connect({ connector: injectedConnector })}
      disabled={isPending || !injectedConnector}
      style={{
        padding: "7px 16px",
        background: "#f59e0b",
        border: "none",
        borderRadius: "6px",
        color: "#0a0a14",
        fontSize: "13px",
        fontWeight: 600,
        cursor: isPending ? "wait" : "pointer",
        opacity: isPending ? 0.7 : 1,
        fontFamily: "'Space Grotesk', -apple-system, sans-serif",
        transition: "opacity 0.15s",
      }}
    >
      {isPending ? "Connecting..." : "Connect Wallet"}
    </button>
  );
}
