"use client";

import type { DecisionEvent } from "@/lib/decisions";
import { shortenHex, explorerTxUrl, formatDecisionScore } from "@/lib/format";

const EVENT_COLORS: Record<DecisionEvent["type"], string> = {
  committed: "#38bdf8",
  revealed:  "#a78bfa",
  scored:    "#34d399",
};

const EVENT_LABELS: Record<DecisionEvent["type"], string> = {
  committed: "COMMIT",
  revealed:  "REVEAL",
  scored:    "SCORED",
};

interface DecisionEventRowProps {
  event: DecisionEvent;
}

export function DecisionEventRow({ event }: DecisionEventRowProps) {
  const color = EVENT_COLORS[event.type];
  const label = EVENT_LABELS[event.type];

  return (
    <tr
      style={{
        borderBottom: "1px solid #1f2937",
        transition: "background 0.15s",
      }}
    >
      <td style={{ padding: "10px 12px", whiteSpace: "nowrap" }}>
        <span
          style={{
            display: "inline-block",
            padding: "2px 8px",
            background: `${color}22`,
            border: `1px solid ${color}55`,
            borderRadius: "4px",
            color,
            fontSize: "10px",
            fontWeight: "700",
            letterSpacing: "0.08em",
            fontFamily: "monospace",
          }}
        >
          {label}
        </span>
      </td>
      <td
        style={{
          padding: "10px 12px",
          fontFamily: "monospace",
          fontSize: "13px",
          color: "#e5e7eb",
        }}
      >
        #{event.decisionId.toString()}
      </td>
      <td
        style={{
          padding: "10px 12px",
          fontFamily: "monospace",
          fontSize: "12px",
          color: "#9ca3af",
        }}
      >
        Agent {event.agentId.toString()}
      </td>
      <td style={{ padding: "10px 12px" }}>
        {event.type === "committed" && event.commitHash && (
          <span
            style={{
              fontFamily: "monospace",
              fontSize: "11px",
              color: "#6b7280",
            }}
          >
            {shortenHex(event.commitHash)}
          </span>
        )}
        {event.type === "revealed" && event.txRef && (
          <span
            style={{
              fontFamily: "monospace",
              fontSize: "11px",
              color: "#6b7280",
            }}
          >
            txRef: {shortenHex(event.txRef)}
          </span>
        )}
        {event.type === "scored" && event.score !== undefined && (
          <span
            style={{
              fontFamily: "monospace",
              fontSize: "12px",
              fontWeight: "700",
              color: event.score >= 0n ? "#34d399" : "#f87171",
            }}
          >
            {formatDecisionScore(event.score, event.decimals ?? 18)}
          </span>
        )}
      </td>
      <td style={{ padding: "10px 12px", textAlign: "right" }}>
        <a
          href={explorerTxUrl(event.txHash)}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            fontFamily: "monospace",
            fontSize: "11px",
            color: "#60a5fa",
            textDecoration: "none",
          }}
        >
          {shortenHex(event.txHash)} ↗
        </a>
      </td>
    </tr>
  );
}
