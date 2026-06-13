"use client";

import { formatScore } from "@/lib/format";

interface ScoreBadgeProps {
  score: bigint;
  size?: "sm" | "md" | "lg";
}

function scoreColor(score: bigint): string {
  const pct = Number(score) / 1e16;
  if (pct >= 75) return "#10b981"; // green
  if (pct >= 50) return "#f59e0b"; // amber
  if (pct >= 25) return "#f97316"; // orange
  return "#ef4444"; // red
}

export function ScoreBadge({ score, size = "md" }: ScoreBadgeProps) {
  const color = scoreColor(score);
  const pct = Number(score) / 1e16;
  const fontSize = size === "lg" ? "20px" : size === "sm" ? "11px" : "14px";
  const padding = size === "lg" ? "6px 14px" : size === "sm" ? "2px 8px" : "4px 10px";

  return (
    <span
      style={{
        display: "inline-block",
        padding,
        background: `${color}22`,
        border: `1px solid ${color}66`,
        borderRadius: "20px",
        color,
        fontSize,
        fontWeight: "700",
        fontFamily: "monospace",
        whiteSpace: "nowrap",
      }}
      title={`Raw score: ${score.toString()} / 1e18`}
    >
      {formatScore(score)}
      {/* small arc bar */}
      <span
        style={{
          display: "inline-block",
          marginLeft: "6px",
          width: "40px",
          height: "4px",
          background: "#1f2937",
          borderRadius: "2px",
          verticalAlign: "middle",
          position: "relative",
          overflow: "hidden",
        }}
      >
        <span
          style={{
            display: "block",
            width: `${pct}%`,
            height: "100%",
            background: color,
            borderRadius: "2px",
          }}
        />
      </span>
    </span>
  );
}
