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
    padding: "9px 13px",
    background: "#0f1117",
    border: "1px solid #243048",
    borderRadius: "6px",
    color: "#f0f0f0",
    fontSize: "13px",
    fontFamily: "'Space Mono', monospace",
    outline: "none",
    boxSizing: "border-box" as const,
    transition: "border-color 0.15s",
  };

  return (
    <div
      style={{
        background: "#131820",
        border: "1px solid #1a2235",
        borderRadius: "12px",
        padding: "24px 28px",
        fontFamily: "'Space Grotesk', -apple-system, sans-serif",
      }}
    >
      <h3
        style={{
          margin: "0 0 16px 0",
          fontSize: "15px",
          fontWeight: 600,
          color: "#f0f0f0",
        }}
      >
        Register Agent
      </h3>

      {!isConnected && (
        <div
          style={{
            padding: "10px 14px",
            background: "#1a1200",
            border: "1px solid #78350f",
            borderRadius: "6px",
            color: "#f59e0b",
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
            background: "rgba(16,185,129,0.08)",
            border: "1px solid #0f766e",
            borderRadius: "6px",
            color: "#10b981",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          Agent registered.{" "}
          <a
            href={explorerTxUrl(txHash)}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#10b981", fontFamily: "'Space Mono', monospace" }}
          >
            View tx
          </a>
        </div>
      )}

      {error && (
        <div
          style={{
            padding: "10px 14px",
            background: "rgba(239,68,68,0.08)",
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
              fontWeight: 600,
              color: "#6b7280",
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              marginBottom: "6px",
              fontVariant: "small-caps",
            }}
          >
            Agent Registration URI
          </label>
          <input
            type="text"
            value={agentURI}
            onChange={(e) => setAgentURI(e.target.value)}
            placeholder="ipfs://Qm... or https://.../agent.json"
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
            background:
              !isConnected || isPending || isConfirming
                ? "#1a2235"
                : "#f59e0b",
            border: "none",
            borderRadius: "6px",
            color:
              !isConnected || isPending || isConfirming ? "#4b5563" : "#0a0a14",
            fontSize: "13px",
            fontWeight: 600,
            cursor:
              isConnected && !isPending && !isConfirming ? "pointer" : "not-allowed",
            fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            transition: "background 0.15s, color 0.15s",
          }}
        >
          {isPending ? "Confirm..." : isConfirming ? "Confirming..." : "Register"}
        </button>
      </form>
    </div>
  );
}
