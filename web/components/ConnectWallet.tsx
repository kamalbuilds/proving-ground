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
        <span style={{ fontFamily: "monospace", fontSize: "13px", color: "#6ee7b7" }}>
          {shortenHex(address)}
        </span>
        <button
          onClick={() => disconnect()}
          style={{
            padding: "6px 12px",
            background: "transparent",
            border: "1px solid #4b5563",
            borderRadius: "6px",
            color: "#9ca3af",
            fontSize: "12px",
            cursor: "pointer",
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
        padding: "8px 16px",
        background: "linear-gradient(135deg, #10b981, #059669)",
        border: "none",
        borderRadius: "6px",
        color: "white",
        fontSize: "13px",
        fontWeight: "600",
        cursor: isPending ? "wait" : "pointer",
        opacity: isPending ? 0.7 : 1,
      }}
    >
      {isPending ? "Connecting…" : "Connect Wallet"}
    </button>
  );
}
