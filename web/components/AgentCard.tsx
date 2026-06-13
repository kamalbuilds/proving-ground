"use client";

import Link from "next/link";
import type { AgentRow } from "@/lib/leaderboard";
import { ScoreBadge } from "./ScoreBadge";
import { shortenHex, explorerAddrUrl } from "@/lib/format";

interface AgentCardProps {
  agent: AgentRow;
}

const RANK_COLORS = ["#fbbf24", "#9ca3af", "#cd7c3a"];

export function AgentCard({ agent }: AgentCardProps) {
  const rankColor = RANK_COLORS[agent.rank - 1] ?? "#4b5563";
  const rankStr = agent.rank <= 3 ? ["🥇", "🥈", "🥉"][agent.rank - 1] : `#${agent.rank}`;

  return (
    <div
      style={{
        background: "#111827",
        border: "1px solid #1f2937",
        borderRadius: "12px",
        padding: "20px 24px",
        display: "flex",
        alignItems: "center",
        gap: "20px",
        transition: "border-color 0.2s",
      }}
    >
      {/* rank */}
      <div
        style={{
          minWidth: "48px",
          textAlign: "center",
          fontSize: "22px",
          fontWeight: "800",
          color: rankColor,
          fontFamily: "monospace",
        }}
      >
        {rankStr}
      </div>

      {/* identity */}
      <div style={{ flex: 1, minWidth: 0 }}>
        <div
          style={{
            fontSize: "13px",
            color: "#6ee7b7",
            fontFamily: "monospace",
            fontWeight: "600",
            marginBottom: "4px",
          }}
        >
          Agent {agent.agentId.toString()}
        </div>
        <div style={{ fontSize: "11px", color: "#6b7280", fontFamily: "monospace" }}>
          Owner:{" "}
          <a
            href={explorerAddrUrl(agent.owner)}
            target="_blank"
            rel="noopener noreferrer"
            style={{ color: "#60a5fa", textDecoration: "none" }}
          >
            {shortenHex(agent.owner)}
          </a>
        </div>
        {agent.agentWallet !== "0x0000000000000000000000000000000000000000" && (
          <div style={{ fontSize: "11px", color: "#6b7280", fontFamily: "monospace" }}>
            Wallet:{" "}
            <a
              href={explorerAddrUrl(agent.agentWallet)}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#60a5fa", textDecoration: "none" }}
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
        <div style={{ fontSize: "11px", color: "#6b7280" }}>
          {agent.scoredDecisions.toString()} decisions
        </div>
        <div style={{ fontSize: "11px", color: "#6b7280" }}>
          {agent.rawFeedbackCount.toString()} reviews
        </div>
      </div>

      {/* action */}
      <Link
        href={`/inspector/${agent.agentId.toString()}`}
        style={{
          padding: "8px 14px",
          background: "transparent",
          border: "1px solid #374151",
          borderRadius: "8px",
          color: "#9ca3af",
          fontSize: "12px",
          textDecoration: "none",
          whiteSpace: "nowrap",
          transition: "border-color 0.2s, color 0.2s",
        }}
      >
        Inspect →
      </Link>
    </div>
  );
}
