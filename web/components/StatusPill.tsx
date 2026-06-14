"use client";

import type { JobStatus } from "@/lib/jobs";

const STATUS_STYLES: Record<JobStatus, { bg: string; text: string; border: string }> = {
  Open:        { bg: "rgba(14,165,233,0.1)",  text: "#38bdf8", border: "rgba(14,165,233,0.3)"  },
  Negotiating: { bg: "rgba(167,139,250,0.1)", text: "#c4b5fd", border: "rgba(167,139,250,0.3)" },
  Active:      { bg: "rgba(16,185,129,0.1)",  text: "#10b981", border: "rgba(16,185,129,0.3)"  },
  Delivered:   { bg: "rgba(245,158,11,0.1)",  text: "#f59e0b", border: "rgba(245,158,11,0.3)"  },
  Complete:    { bg: "rgba(34,197,94,0.1)",   text: "#86efac", border: "rgba(34,197,94,0.3)"   },
  Disputed:    { bg: "rgba(239,68,68,0.1)",   text: "#ef4444", border: "rgba(239,68,68,0.3)"   },
  Refunded:    { bg: "rgba(107,114,128,0.1)", text: "#9ca3af", border: "rgba(107,114,128,0.3)" },
};

export function StatusPill({ status }: { status: JobStatus }) {
  const { bg, text, border } = STATUS_STYLES[status] ?? STATUS_STYLES.Open;
  return (
    <span
      style={{
        padding: "2px 10px",
        background: bg,
        border: `1px solid ${border}`,
        borderRadius: "12px",
        color: text,
        fontSize: "11px",
        fontWeight: 600,
        letterSpacing: "0.05em",
        textTransform: "uppercase",
        whiteSpace: "nowrap",
        fontFamily: "'Space Grotesk', -apple-system, sans-serif",
      }}
    >
      {status}
    </span>
  );
}
