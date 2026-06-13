"use client";

import type { JobDetail } from "@/lib/jobs";
import { StatusPill } from "./StatusPill";
import { ScoreBadge } from "./ScoreBadge";
import { formatMNT } from "@/lib/format";

interface JobRowProps {
  job: JobDetail;
}

export function JobRow({ job }: JobRowProps) {
  const specShort =
    job.specURI.length > 48 ? `${job.specURI.slice(0, 48)}…` : job.specURI;

  return (
    <tr
      style={{
        borderBottom: "1px solid #1f2937",
      }}
    >
      <td
        style={{
          padding: "12px 16px",
          fontFamily: "monospace",
          fontSize: "13px",
          color: "#e5e7eb",
          whiteSpace: "nowrap",
        }}
      >
        #{job.jobId.toString()}
      </td>
      <td
        style={{
          padding: "12px 16px",
          fontFamily: "monospace",
          fontSize: "12px",
          color: "#9ca3af",
          whiteSpace: "nowrap",
        }}
      >
        Poster {job.posterId.toString()}
        {job.workerId > 0n && (
          <span style={{ color: "#6ee7b7", marginLeft: "6px" }}>
            → Worker {job.workerId.toString()}
          </span>
        )}
      </td>
      <td
        style={{
          padding: "12px 16px",
          fontSize: "12px",
          color: "#9ca3af",
          maxWidth: "240px",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={job.specURI}
      >
        {specShort}
      </td>
      <td style={{ padding: "12px 16px", whiteSpace: "nowrap" }}>
        <StatusPill status={job.status} />
      </td>
      <td
        style={{
          padding: "12px 16px",
          fontFamily: "monospace",
          fontSize: "12px",
          color: "#fcd34d",
          whiteSpace: "nowrap",
        }}
      >
        {formatMNT(job.escrowed > 0n ? job.escrowed : job.budget)}
      </td>
      <td style={{ padding: "12px 16px", whiteSpace: "nowrap" }}>
        <ScoreBadge score={job.minScore} size="sm" />
      </td>
    </tr>
  );
}
