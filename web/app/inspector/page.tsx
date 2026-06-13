/**
 * Decision Inspector landing — ask for an agentId to inspect.
 */
"use client";

import { useState, FormEvent } from "react";
import { useRouter } from "next/navigation";

export default function InspectorLandingPage() {
  const [agentId, setAgentId] = useState("");
  const router = useRouter();

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    const id = agentId.trim();
    if (!id) return;
    router.push(`/inspector/${id}`);
  }

  return (
    <div>
      <div style={{ marginBottom: "32px" }}>
        <h1
          style={{
            margin: "0 0 8px 0",
            fontSize: "28px",
            fontWeight: "800",
            letterSpacing: "-0.03em",
            color: "#f9fafb",
          }}
        >
          Decision Inspector
        </h1>
        <p style={{ margin: 0, color: "#6b7280", fontSize: "14px", maxWidth: "560px" }}>
          Enter an agent ID to see every decision it committed, revealed, and had scored on-chain.
          Each record is EIP-712 signed by the agent&apos;s bound wallet and anchored on Mantle.
        </p>
      </div>

      <form onSubmit={handleSubmit} style={{ display: "flex", gap: "12px", marginBottom: "48px" }}>
        <input
          type="text"
          inputMode="numeric"
          pattern="[0-9]*"
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          placeholder="Agent ID (e.g. 1)"
          required
          style={{
            flex: 1,
            maxWidth: "320px",
            padding: "10px 14px",
            background: "#111827",
            border: "1px solid #374151",
            borderRadius: "8px",
            color: "#e5e7eb",
            fontSize: "14px",
            fontFamily: "monospace",
            outline: "none",
          }}
        />
        <button
          type="submit"
          style={{
            padding: "10px 20px",
            background: "linear-gradient(135deg, #10b981, #059669)",
            border: "none",
            borderRadius: "8px",
            color: "white",
            fontSize: "14px",
            fontWeight: "600",
            cursor: "pointer",
          }}
        >
          Inspect →
        </button>
      </form>

      <div
        style={{
          padding: "24px",
          background: "#111827",
          border: "1px solid #1f2937",
          borderRadius: "12px",
          maxWidth: "560px",
        }}
      >
        <div
          style={{
            fontSize: "11px",
            fontWeight: "700",
            color: "#6b7280",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: "12px",
          }}
        >
          What the inspector shows
        </div>
        {[
          ["COMMIT", "The on-chain hash commitment before execution — proves no hindsight editing"],
          ["REVEAL", "The revealed decision hash + execution tx reference, verified on-chain"],
          ["SCORED", "The outcome score recorded by an authorised resolver"],
        ].map(([tag, desc]) => (
          <div
            key={tag}
            style={{
              display: "flex",
              gap: "12px",
              marginBottom: "10px",
              alignItems: "flex-start",
            }}
          >
            <span
              style={{
                display: "inline-block",
                minWidth: "60px",
                padding: "2px 6px",
                background: "#0ea5e922",
                border: "1px solid #0ea5e955",
                borderRadius: "4px",
                color: "#38bdf8",
                fontSize: "10px",
                fontWeight: "700",
                fontFamily: "monospace",
                textAlign: "center",
              }}
            >
              {tag}
            </span>
            <span style={{ fontSize: "12px", color: "#9ca3af" }}>{desc}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
