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
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
      <div style={{ marginBottom: "40px" }}>
        <h1
          style={{
            margin: "0 0 10px 0",
            fontSize: "32px",
            fontWeight: 600,
            letterSpacing: "-0.03em",
            color: "#f0f0f0",
          }}
        >
          Decision Inspector
        </h1>
        <p style={{ margin: 0, color: "#9ca3af", fontSize: "14px", maxWidth: "560px", lineHeight: 1.6 }}>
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
            background: "#0f1117",
            border: "1px solid #243048",
            borderRadius: "8px",
            color: "#f0f0f0",
            fontSize: "14px",
            fontFamily: "'Space Mono', monospace",
            outline: "none",
            transition: "border-color 0.15s",
          }}
          onFocus={(e) => {
            (e.target as HTMLInputElement).style.borderColor = "#f59e0b";
            (e.target as HTMLInputElement).style.boxShadow = "0 0 0 3px rgba(245,158,11,0.12)";
          }}
          onBlur={(e) => {
            (e.target as HTMLInputElement).style.borderColor = "#243048";
            (e.target as HTMLInputElement).style.boxShadow = "none";
          }}
        />
        <button
          type="submit"
          style={{
            padding: "10px 20px",
            background: "#f59e0b",
            border: "none",
            borderRadius: "6px",
            color: "#0a0a14",
            fontSize: "14px",
            fontWeight: 600,
            cursor: "pointer",
            fontFamily: "'Space Grotesk', -apple-system, sans-serif",
          }}
        >
          Inspect
        </button>
      </form>

      <div
        style={{
          padding: "24px",
          background: "#131820",
          border: "1px solid #1a2235",
          borderRadius: "12px",
          maxWidth: "560px",
        }}
      >
        <div
          style={{
            fontSize: "11px",
            fontWeight: 600,
            color: "#6b7280",
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            marginBottom: "16px",
            fontVariant: "small-caps",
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
              marginBottom: "12px",
              alignItems: "flex-start",
            }}
          >
            <span
              style={{
                display: "inline-block",
                minWidth: "64px",
                padding: "2px 8px",
                background: "rgba(14, 165, 233, 0.1)",
                border: "1px solid rgba(14, 165, 233, 0.3)",
                borderRadius: "4px",
                color: "#38bdf8",
                fontSize: "10px",
                fontWeight: 700,
                fontFamily: "'Space Mono', monospace",
                textAlign: "center",
                letterSpacing: "0.04em",
              }}
            >
              {tag}
            </span>
            <span style={{ fontSize: "12px", color: "#9ca3af", lineHeight: 1.5 }}>{desc}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
