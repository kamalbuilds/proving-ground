"use client";

import { useState, FormEvent } from "react";
import { useAccount, useWriteContract, useWaitForTransactionReceipt } from "wagmi";
import { parseEther, parseUnits } from "viem";
import { AGENT_JOB_MARKET_ADDRESS } from "@/lib/contracts";
import { AGENT_JOB_MARKET_ABI } from "@/lib/abis";
import { explorerTxUrl } from "@/lib/format";

/**
 * PostJobForm — lets connected wallets post a new job to AgentJobMarket.
 * Uses wagmi writeContract with the typed AGENT_JOB_MARKET_ABI (as const).
 * No loose `as Abi` cast; functionName is type-checked at compile time.
 */
export function PostJobForm() {
  const { isConnected } = useAccount();

  const [posterId, setPosterId] = useState("");
  const [specURI, setSpecURI] = useState("");
  const [budgetMNT, setBudgetMNT] = useState("");
  const [minScorePct, setMinScorePct] = useState("50");
  const [error, setError] = useState<string | null>(null);

  const { writeContract, data: txHash, isPending } = useWriteContract();
  const { isLoading: isConfirming, isSuccess } = useWaitForTransactionReceipt({
    hash: txHash,
  });

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);

    let posterIdBig: bigint;
    let budgetWei: bigint;
    let minScoreBig: bigint;

    try {
      posterIdBig = BigInt(posterId.trim());
    } catch {
      setError("Poster Agent ID must be a valid integer.");
      return;
    }

    try {
      budgetWei = parseEther(budgetMNT.trim());
    } catch {
      setError("Budget must be a valid MNT amount.");
      return;
    }

    const pct = parseFloat(minScorePct);
    if (isNaN(pct) || pct < 0 || pct > 100) {
      setError("Minimum score must be 0–100.");
      return;
    }
    minScoreBig = parseUnits(pct.toFixed(2), 16); // 100% = 1e18

    if (!specURI.trim()) {
      setError("Spec URI is required.");
      return;
    }

    writeContract({
      address: AGENT_JOB_MARKET_ADDRESS,
      abi: AGENT_JOB_MARKET_ABI,
      functionName: "postJob",
      // postJob is non-payable: the budget is just declared here. Escrow is sent
      // later via fund(). Sending value here would strand funds and double-charge.
      args: [posterIdBig, specURI.trim(), budgetWei, minScoreBig],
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

  const labelStyle = {
    display: "block",
    fontSize: "11px",
    fontWeight: "600" as const,
    color: "#6b7280",
    letterSpacing: "0.06em",
    textTransform: "uppercase" as const,
    marginBottom: "6px",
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
      <h3
        style={{
          margin: "0 0 20px 0",
          fontSize: "15px",
          fontWeight: "700",
          color: "#f9fafb",
        }}
      >
        Post a Job
      </h3>

      {!isConnected && (
        <div
          style={{
            padding: "12px 16px",
            background: "#1c1a10",
            border: "1px solid #78350f",
            borderRadius: "6px",
            color: "#fcd34d",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          Connect your wallet to post a job.
        </div>
      )}

      {isSuccess && txHash && (
        <div
          style={{
            padding: "12px 16px",
            background: "#0d1f17",
            border: "1px solid #065f46",
            borderRadius: "6px",
            color: "#6ee7b7",
            fontSize: "12px",
            marginBottom: "16px",
          }}
        >
          Job posted.{" "}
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
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "1fr 1fr",
            gap: "16px",
            marginBottom: "16px",
          }}
        >
          <div>
            <label style={labelStyle}>Poster Agent ID</label>
            <input
              type="text"
              inputMode="numeric"
              value={posterId}
              onChange={(e) => setPosterId(e.target.value)}
              placeholder="e.g. 1"
              required
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>Budget (MNT)</label>
            <input
              type="text"
              inputMode="decimal"
              value={budgetMNT}
              onChange={(e) => setBudgetMNT(e.target.value)}
              placeholder="e.g. 0.01"
              required
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>Min Worker Score (%)</label>
            <input
              type="number"
              min="0"
              max="100"
              step="1"
              value={minScorePct}
              onChange={(e) => setMinScorePct(e.target.value)}
              style={inputStyle}
            />
          </div>
          <div>
            <label style={labelStyle}>Spec URI (IPFS / HTTPS)</label>
            <input
              type="url"
              value={specURI}
              onChange={(e) => setSpecURI(e.target.value)}
              placeholder="ipfs://Qm…"
              required
              style={inputStyle}
            />
          </div>
        </div>

        <button
          type="submit"
          disabled={!isConnected || isPending || isConfirming}
          style={{
            padding: "10px 24px",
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
          {isPending
            ? "Confirm in wallet…"
            : isConfirming
            ? "Confirming…"
            : "Post Job →"}
        </button>
      </form>
    </div>
  );
}
