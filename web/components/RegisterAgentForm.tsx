"use client";

import { useState, FormEvent } from "react";
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { ERC8004_IDENTITY_REGISTRY } from "@/lib/contracts";
import { IDENTITY_REGISTRY_ABI } from "@/lib/abis";
import { explorerTxUrl } from "@/lib/format";

/**
 * RegisterAgentForm — calls IdentityRegistry.register(agentURI) with typed ABI.
 * No loose `as Abi` cast; functionName is validated at compile time.
 */
export function RegisterAgentForm() {
  const { isConnected } = useAccount();
  const [agentURI, setAgentURI] = useState("");
  const [error, setError] = useState<string | null>(null);

  const { writeContract, data: txHash, isPending } = useWriteContract();
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({ hash: txHash });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const uri = agentURI.trim();
    if (!uri) {
      setError("Agent URI is required.");
      return;
    }
    writeContract({
      address: ERC8004_IDENTITY_REGISTRY,
      abi: IDENTITY_REGISTRY_ABI,
      functionName: "register",
      args: [uri],
    });
  }

  const inputStyle = {
    width: "100%",
    padding: "8px 12px",
    background: "#0a0f1a",
    border: "1px solid #374151",
    borderRadius: "6px",
    color: "#e5e7eb",
    fontSize: "13px",
    fontFamily: "monospace",
    outline: "none",
    boxSizing: "border-box" as const,
  };

  return (
    <div
      style={{
        background: "#111827",
        border: "1px solid #1f2937",
        borderRadius: "12px",
        padding: "24px 28px",
      }}
    >
      <h3 style={{ margin: "0 0 16px 0", fontSize: "15px", fontWeight: "700", color: "#f9fafb" }}>
        Register Agent
      </h3>

      {!isConnected && (
        <div
          style={{
            padding: "10px 14px",
            background: "#1c1a10",
            border: "1px solid #78350f",
            borderRadius: "6px",
            color: "#fcd34d",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          Connect your wallet to register.
        </div>
      )}

      {isSuccess && txHash && (
        <div
          style={{
            padding: "10px 14px",
            background: "#0d1f17",
            border: "1px solid #065f46",
            borderRadius: "6px",
            color: "#6ee7b7",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          Agent registered.{" "}
          <a
            href={explorerTxUrl(txHash)}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#34d399", fontFamily: "monospace" }}
          >
            View tx ↗
          </a>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: "10px 14px",
            background: "#1c1010",
            border: "1px solid #7f1d1d",
            borderRadius: "6px",
            color: "#fca5a5",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit}>
        <div style={{ marginBottom: "16px" }}>
          <label
            style={{
              display: "block",
              fontSize: "11px",
              fontWeight: "600",
              color: "#6b7280",
              letterSpacing: "0.06em",
              textTransform: "uppercase",
              marginBottom: "6px",
            }}
          >
            Agent Registration URI
          </label>
          <input
            type="text"
            value={agentURI}
            onChange={(e) => setAgentURI(e.target.value)}
            placeholder="ipfs://Qm… or https://…/agent.json"
            required
            style={inputStyle}
          />
          <div style={{ marginTop: "6px", fontSize: "11px", color: "#4b5563" }}>
            URI must resolve to an ERC-8004 agent registration JSON file.
          </div>
        </div>

        <button
          type="submit"
          disabled={!isConnected || isPending || isConfirming}
          style={{
            padding: "10px 22px",
            background: isConnected ? "linear-gradient(135deg, #10b981, #059669)" : "#374151",
            border: "none",
            borderRadius: "8px",
            color: isConnected ? "white" : "#6b7280",
            fontSize: "13px",
            fontWeight: "600",
            cursor: isConnected && !isPending && !isConfirming ? "pointer" : "not-allowed",
            opacity: isPending || isConfirming ? 0.7 : 1,
          }}
        >
          {isPending ? "Confirm…" : isConfirming ? "Confirming…" : "Register →"}
        </button>
      </form>
    </div>
  );
}
