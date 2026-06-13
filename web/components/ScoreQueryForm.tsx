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
    padding: "8px 12px",
    background: "#0a0f1a",
    border: "1px solid #374151",
    borderRadius: "6px",
    color: "#e5e7eb",
    fontSize: "13px",
    fontFamily: "monospace",
    outline: "none",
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
            background: "linear-gradient(135deg, #6366f1, #4f46e5)",
            border: "none",
            borderRadius: "6px",
            color: "white",
            fontSize: "13px",
            fontWeight: "600",
            cursor: loading ? "wait" : "pointer",
            opacity: loading ? 0.7 : 1,
            whiteSpace: "nowrap",
          }}
        >
          {loading ? "Querying…" : "Get Score"}
        </button>
      </form>

      {error && (
        <div
          style={{
            padding: "10px 14px",
            background: "#1c1010",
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
                  padding: "4px 0",
                  borderBottom: "1px solid #1f2937",
                }}
              >
                <span style={{ color: "#6b7280" }}>{label}</span>
                <span style={{ color: "#e5e7eb", fontFamily: "monospace" }}>{value}</span>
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
              border: "1px solid #374151",
              borderRadius: "6px",
              color: "#9ca3af",
              fontSize: "12px",
              textDecoration: "none",
            }}
          >
            View decision log →
          </Link>
        </div>
      )}
    </div>
  );
}
