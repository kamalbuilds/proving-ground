"use client";

import { useState, FormEvent } from "react";
import { ScoreBadge } from "./ScoreBadge";
import { formatDecisionScore } from "@/lib/format";
import Link from "next/link";

interface ScoreResult {
  agentId: string;
  compositeScore: string;
  rawFeedbackCount: string;
  rawFeedbackValue: string;
  scoredDecisions: string;
  meanDecisionScore: string;
}

/**
 * ScoreQueryForm — calls /api/score?agentId=<id> and displays the result.
 * Client component; all chain reads happen in the API route on the server.
 */
export function ScoreQueryForm() {
  const [agentId, setAgentId] = useState("");
  const [result, setResult] = useState<ScoreResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setResult(null);
    setLoading(true);

    try {
      const res = await fetch(`/api/score?agentId=${encodeURIComponent(agentId.trim())}`);
      const json = (await res.json()) as { ok: boolean; data?: ScoreResult; error?: string };
      if (!json.ok || !json.data) {
        setError(json.error ?? "Unknown error from oracle");
      } else {
        setResult(json.data);
      }
    } catch (err) {
      console.error("[ScoreQueryForm] fetch failed:", err);
      setError(err instanceof Error ? err.message : "Network error");
    } finally {
      setLoading(false);
    }
  }

  const inputStyle = {
    flex: 1,
    padding: "9px 13px",
    background: "#0f1117",
    border: "1px solid #243048",
    borderRadius: "6px",
    color: "#f0f0f0",
    fontSize: "13px",
    fontFamily: "'Space Mono', monospace",
    outline: "none",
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
      <h3 style={{ margin: "0 0 16px 0", fontSize: "15px", fontWeight: 600, color: "#f0f0f0" }}>
        Query Reputation Score
      </h3>

      <form
        onSubmit={handleSubmit}
        style={{ display: "flex", gap: "10px", marginBottom: "20px" }}
      >
        <input
          type="text"
          inputMode="numeric"
          value={agentId}
          onChange={(e) => setAgentId(e.target.value)}
          placeholder="Agent ID"
          required
          style={inputStyle}
        />
        <button
          type="submit"
          disabled={loading}
          style={{
            padding: "8px 16px",
            background: loading ? "#1a2235" : "#f59e0b",
            border: "none",
            borderRadius: "6px",
            color: loading ? "#4b5563" : "#0a0a14",
            fontSize: "13px",
            fontWeight: 600,
            cursor: loading ? "wait" : "pointer",
            whiteSpace: "nowrap",
            fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            transition: "background 0.15s, color 0.15s",
          }}
        >
          {loading ? "Querying..." : "Get Score"}
        </button>
      </form>

      {error && (
        <div
          style={{
            padding: "10px 14px",
            background: "rgba(239,68,68,0.08)",
            border: "1px solid #7f1d1d",
            borderRadius: "6px",
            color: "#fca5a5",
            fontSize: "12px",
          }}
        >
          {error}
        </div>
      )}

      {result && (
        <div>
          <div style={{ marginBottom: "12px" }}>
            <ScoreBadge score={BigInt(result.compositeScore)} size="lg" />
          </div>

          <div style={{ display: "flex", flexDirection: "column", gap: "6px" }}>
            {[
              ["Agent ID", result.agentId],
              ["Composite Score (raw)", result.compositeScore],
              ["Feedback count", result.rawFeedbackCount],
              ["Raw feedback value", result.rawFeedbackValue],
              ["Scored decisions", result.scoredDecisions],
              ["Mean decision score", formatDecisionScore(BigInt(result.meanDecisionScore))],
            ].map(([label, value]) => (
              <div
                key={label}
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  fontSize: "12px",
                  padding: "6px 0",
                  borderBottom: "1px solid #1a2235",
                }}
              >
                <span style={{ color: "#6b7280" }}>{label}</span>
                <span
                  style={{
                    color: "#f0f0f0",
                    fontFamily: "'Space Mono', monospace",
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {value}
                </span>
              </div>
            ))}
          </div>

          <Link
            href={`/inspector/${result.agentId}`}
            style={{
              display: "inline-block",
              marginTop: "14px",
              padding: "6px 14px",
              background: "transparent",
              border: "1px solid #243048",
              borderRadius: "6px",
              color: "#9ca3af",
              fontSize: "12px",
              textDecoration: "none",
              fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            }}
          >
            View decision log
          </Link>
        </div>
      )}
    </div>
  );
}
