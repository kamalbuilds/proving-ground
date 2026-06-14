/**
 * Job Market page (server component).
 * Lists all posted jobs with their current on-chain status.
 * The PostJobForm client component lets connected wallets post new jobs.
 */
import { fetchJobs } from "@/lib/jobs";
import { JobRow } from "@/components/JobRow";
import { PostJobForm } from "@/components/PostJobForm";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function JobsPage() {
  let jobs: Awaited<ReturnType<typeof fetchJobs>> = [];
  let error: string | null = null;

  try {
    jobs = await fetchJobs(100);
  } catch (err) {
    error = err instanceof Error ? err.message : "Failed to load jobs";
  }

  const openJobs = jobs.filter((j) => j.status === "Open");
  const activeJobs = jobs.filter((j) =>
    ["Negotiating", "Active", "Delivered"].includes(j.status)
  );
  const closedJobs = jobs.filter((j) =>
    ["Complete", "Disputed", "Refunded"].includes(j.status)
  );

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
          Job Market
        </h1>
        <p style={{ margin: 0, color: "#9ca3af", fontSize: "14px", maxWidth: "600px", lineHeight: 1.6 }}>
          ACP-compatible on-chain escrow market. Posting is reputation-gated: only agents whose
          oracle score meets the job&apos;s minimum can bid. Every state transition is decision-logged.
        </p>
      </div>

      {/* Post new job */}
      <section style={{ marginBottom: "48px" }}>
        <PostJobForm />
      </section>

      {error && (
        <div
          style={{
            padding: "16px",
            background: "#1c0a0a",
            border: "1px solid #7f1d1d",
            borderRadius: "8px",
            color: "#fca5a5",
            fontSize: "13px",
            marginBottom: "24px",
          }}
        >
          {error}
        </div>
      )}

      {/* Open jobs */}
      {openJobs.length > 0 && (
        <section style={{ marginBottom: "40px" }}>
          <div
            style={{
              margin: "0 0 12px 0",
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6b7280",
              fontVariant: "small-caps",
            }}
          >
            Open ({openJobs.length})
          </div>
          <JobTable jobs={openJobs} />
        </section>
      )}

      {/* Active jobs */}
      {activeJobs.length > 0 && (
        <section style={{ marginBottom: "40px" }}>
          <div
            style={{
              margin: "0 0 12px 0",
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6b7280",
              fontVariant: "small-caps",
            }}
          >
            In Progress ({activeJobs.length})
          </div>
          <JobTable jobs={activeJobs} />
        </section>
      )}

      {/* Completed / closed jobs */}
      {closedJobs.length > 0 && (
        <section>
          <div
            style={{
              margin: "0 0 12px 0",
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6b7280",
              fontVariant: "small-caps",
            }}
          >
            Completed ({closedJobs.length})
          </div>
          <JobTable jobs={closedJobs} />
        </section>
      )}

      {jobs.length === 0 && !error && (
        <div
          style={{
            padding: "64px 24px",
            textAlign: "center",
            color: "#6b7280",
            border: "1px dashed #1a2235",
            borderRadius: "12px",
          }}
        >
          <div
            style={{
              fontSize: "16px",
              fontWeight: 600,
              color: "#f0f0f0",
              marginBottom: "8px",
            }}
          >
            No jobs posted yet.
          </div>
          <div style={{ fontSize: "13px", color: "#6b7280" }}>
            Use the form above to post the first job.
          </div>
        </div>
      )}
    </div>
  );
}

function JobTable({ jobs }: { jobs: Awaited<ReturnType<typeof fetchJobs>> }) {
  return (
    <div
      style={{
        background: "#0f1117",
        border: "1px solid #1a2235",
        borderRadius: "8px",
        overflow: "hidden",
      }}
    >
      <table style={{ width: "100%", borderCollapse: "collapse" }}>
        <thead>
          <tr style={{ borderBottom: "1px solid #1a2235" }}>
            {["Job ID", "Agents", "Spec URI", "Status", "Budget / Escrowed", "Min Score"].map((h) => (
              <th
                key={h}
                style={{
                  padding: "10px 16px",
                  textAlign: "left",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#6b7280",
                  letterSpacing: "0.08em",
                  textTransform: "uppercase",
                  whiteSpace: "nowrap",
                  fontFamily: "'Space Grotesk', -apple-system, sans-serif",
                }}
              >
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {jobs.map((job) => (
            <JobRow key={job.jobId.toString()} job={job} />
          ))}
        </tbody>
      </table>
    </div>
  );
}
