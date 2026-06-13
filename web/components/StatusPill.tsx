"use client";

import type { JobStatus } from "@/lib/jobs";

const STATUS_COLORS: Record<JobStatus, { bg: string; text: string }> = {
  Open:        { bg: "#0ea5e922", text: "#38bdf8" },
  Negotiating: { bg: "#a78bfa22", text: "#c4b5fd" },
  Active:      { bg: "#10b98122", text: "#6ee7b7" },
  Delivered:   { bg: "#f59e0b22", text: "#fcd34d" },
  Complete:    { bg: "#22c55e22", text: "#86efac" },
  Disputed:    { bg: "#ef444422", text: "#fca5a5" },
  Refunded:    { bg: "#6b728022", text: "#9ca3af" },
};

export function StatusPill({ status }: { status: JobStatus }) {
  const { bg, text } = STATUS_COLORS[status] ?? STATUS_COLORS.Open;
  return (
    <span
      style={{
        padding: "2px 10px",
        background: bg,
        borderRadius: "12px",
        color: text,
        fontSize: "11px",
        fontWeight: "600",
        letterSpacing: "0.05em",
        textTransform: "uppercase",
        whiteSpace: "nowrap",
      }}
    >
      {status}
    </span>
  );
}
