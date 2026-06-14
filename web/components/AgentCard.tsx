"use client";

import Link from "next/link";
import type { AgentRow } from "@/lib/leaderboard";
import { ScoreBadge } from "./ScoreBadge";
import { shortenHex, explorerAddrUrl } from "@/lib/format";

interface AgentCardProps {
  agent: AgentRow;
}

function RankBox({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <div
        style={{
          width: "40px",
          height: "40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "8px",
          background: "#1a1200",
          border: "1px solid rgba(245, 158, 11, 0.25)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "16px",
          fontWeight: 700,
          color: "#f59e0b",
          flexShrink: 0,
        }}
      >
        1
      </div>
    );
  }
  if (rank === 2) {
    return (
      <div
        style={{
          width: "40px",
          height: "40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "8px",
          background: "#0f1520",
          border: "1px solid rgba(148, 163, 184, 0.2)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "16px",
          fontWeight: 700,
          color: "#94a3b8",
          flexShrink: 0,
        }}
      >
        2
      </div>
    );
  }
  if (rank === 3) {
    return (
      <div
        style={{
          width: "40px",
          height: "40px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "8px",
          background: "#140f0a",
          border: "1px solid rgba(184, 115, 51, 0.25)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "16px",
          fontWeight: 700,
          color: "#b87333",
          flexShrink: 0,
        }}
      >
        3
      </div>
    );
  }
  return (
    <div
      style={{
        width: "40px",
        height: "40px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "'Space Mono', monospace",
        fontSize: "13px",
        fontWeight: 400,
        color: "#4b5563",
        flexShrink: 0,
      }}
    >
      #{rank}
    </div>
  );
}

export function AgentCard({ agent }: AgentCardProps) {
  return (
    <div
      style={{
        background: "#131820",
        border: "1px solid #1a2235",
        borderRadius: "12px",
        padding: "20px 24px",
        display: "flex",
        alignItems: "center",
        gap: "20px",
        transition: "background 0.2s, border-color 0.2s, transform 0.2s",
        fontFamily: "'Space Grotesk', -apple-system, sans-serif",
      }}
      onMouseEnter={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = "#16202e";
        (e.currentTarget as HTMLDivElement).style.borderColor = "#243048";
        (e.currentTarget as HTMLDivElement).style.transform = "translateY(-2px)";
      }}
      onMouseLeave={(e) => {
        (e.currentTarget as HTMLDivElement).style.background = "#131820";
        (e.currentTarget as HTMLDivElement).style.borderColor = "#1a2235";
        (e.currentTarget as HTMLDivElement).style.transform = "translateY(0)";
      }}
    >
      {/* rank */}
      <RankBox rank={agent.rank} />

      {/* identity */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            display: "inline-flex",
            alignItems: "center",
            background: "#1a2235",
            border: "1px solid #243048",
            borderRadius: "6px",
            padding: "3px 10px",
            marginBottom: "6px",
            fontFamily: "'Space Mono', monospace",
            fontSize: "13px",
            fontWeight: 600,
            color: "#f0f0f0",
          }}
        >
          A{agent.agentId.toString()}
        </div>
        <div style={{ fontSize: "11px", color: "#6b7280", fontFamily: "'Space Mono', monospace" }}>
          Owner:{" "}
          <a
            href={explorerAddrUrl(agent.owner)}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#9ca3af", textDecoration: "none" }}
          >
            {shortenHex(agent.owner)}
          </a>
        </div>
        {agent.agentWallet !== "0x0000000000000000000000000000000000000000" && (
          <div style={{ fontSize: "11px", color: "#6b7280", fontFamily: "'Space Mono', monospace" }}>
            Wallet:{" "}
            <a
              href={explorerAddrUrl(agent.agentWallet)}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#9ca3af", textDecoration: "none" }}
            >
              {shortenHex(agent.agentWallet)}
            </a>
          </div>
        )}
      </div>

      {/* stats */}
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-end",
          gap: "6px",
          minWidth: "120px",
        }}
      >
        <ScoreBadge score={agent.compositeScore} size="md" />
        <div
          style={{
            fontSize: "11px",
            color: "#6b7280",
            fontFamily: "'Space Mono', monospace",
            fontVariant: "small-caps",
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          {agent.scoredDecisions.toString()} decisions
        </div>
        <div
          style={{
            fontSize: "11px",
            color: "#6b7280",
            fontFamily: "'Space Mono', monospace",
            fontVariant: "small-caps",
            textTransform: "uppercase",
            letterSpacing: "0.04em",
          }}
        >
          {agent.rawFeedbackCount.toString()} reviews
        </div>
      </div>

      {/* action */}
      <Link
        href={`/inspector/${agent.agentId.toString()}`}
        style={{
          padding: "8px 14px",
          background: "transparent",
          border: "1px solid #243048",
          borderRadius: "6px",
          color: "#9ca3af",
          fontSize: "12px",
          textDecoration: "none",
          whiteSpace: "nowrap",
          transition: "border-color 0.15s, color 0.15s",
          fontFamily: "'Space Grotesk', -apple-system, sans-serif",
          fontWeight: 500,
        }}
      >
        Inspect
      </Link>
    </div>
  );
}
