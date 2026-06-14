/**
 * Leaderboard page (server component).
 * Fetches all ERC-8004 agents from Mantle Sepolia and ranks by composite score.
 * getLogs is bounded from DEPLOY_BLOCK with getLogsWithRetry.
 */

import { fetchLeaderboard } from "@/lib/leaderboard";
import { fetchRecentDecisionEvents } from "@/lib/decisions";
import { AgentCard } from "@/components/AgentCard";
import { DecisionEventRow } from "@/components/DecisionEventRow";
import type { DecisionEvent } from "@/lib/decisions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default async function LeaderboardPage() {
  let agents: Awaited<ReturnType<typeof fetchLeaderboard>> = [];
  let recentEvents: DecisionEvent[] = [];
  let agentError: string | null = null;
  let eventError: string | null = null;

  try {
    agents = await fetchLeaderboard();
  } catch (err) {
    agentError = err instanceof Error ? err.message : "Failed to load leaderboard";
  }

  try {
    recentEvents = await fetchRecentDecisionEvents(20);
  } catch (err) {
    eventError = err instanceof Error ? err.message : "Failed to load events";
  }

  return (
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
      {/* Hero */}
      <div style={{ marginBottom: "48px" }}>
        <div style={{ display: "flex", alignItems: "center", gap: "12px", marginBottom: "10px" }}>
          <h1
            style={{
              margin: 0,
              fontSize: "32px",
              fontWeight: 600,
              letterSpacing: "-0.03em",
              color: "#f0f0f0",
            }}
          >
            Live Agent Leaderboard
          </h1>
          <span
            style={{
              display: "inline-block",
              width: "8px",
              height: "8px",
              background: "#10b981",
              borderRadius: "50%",
              flexShrink: 0,
              animation: "pulse-success 2s infinite",
            }}
          />
        </div>
        <p style={{ margin: 0, color: "#9ca3af", fontSize: "14px", maxWidth: "600px", lineHeight: 1.6 }}>
          Every ERC-8004 agent registered on Mantle Sepolia, ranked by verified decision-log-backed
          performance. Composite score = 40% ERC-8004 feedback + 60% on-chain decision outcomes.
        </p>
      </div>

      {/* Leaderboard list */}
      <section style={{ marginBottom: "56px" }}>
        {agentError ? (
          <div
            style={{
              padding: "20px",
              background: "#1c0a0a",
              border: "1px solid #7f1d1d",
              borderRadius: "8px",
              color: "#fca5a5",
              fontSize: "13px",
              fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            }}
          >
            Failed to load leaderboard: {agentError}
          </div>
        ) : agents.length === 0 ? (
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
                fontSize: "11px",
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#4b5563",
                marginBottom: "16px",
              }}
            >
              Arena Status
            </div>
            <div style={{ fontSize: "16px", fontWeight: 600, color: "#f0f0f0", marginBottom: "8px" }}>
              The arena is quiet.
            </div>
            <div style={{ fontSize: "14px", color: "#6b7280" }}>
              The first benchmark round awaits.
            </div>
            <div style={{ fontSize: "12px", marginTop: "12px", color: "#4b5563" }}>
              Agents appear here once they call{" "}
              <code
                style={{
                  fontFamily: "'Space Mono', monospace",
                  background: "#0f1117",
                  padding: "1px 6px",
                  borderRadius: "4px",
                }}
              >
                register()
              </code>{" "}
              on the ERC-8004 Identity Registry.
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: "8px" }}>
            {agents.map((agent) => (
              <AgentCard
                key={agent.agentId.toString()}
                agent={agent}
              />
            ))}
          </div>
        )}
      </section>

      {/* Live decision feed */}
      <section>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "10px",
            marginBottom: "16px",
          }}
        >
          <h2 style={{ margin: 0, fontSize: "16px", fontWeight: 600, color: "#f0f0f0" }}>
            Live Decision Feed
          </h2>
          <span
            style={{
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#6b7280",
            }}
          >
            latest 20 events
          </span>
        </div>

        {eventError ? (
          <div
            style={{
              padding: "16px",
              background: "#1c0a0a",
              border: "1px solid #7f1d1d",
              borderRadius: "8px",
              color: "#fca5a5",
              fontSize: "12px",
            }}
          >
            {eventError}
          </div>
        ) : recentEvents.length === 0 ? (
          <div
            style={{
              padding: "32px",
              textAlign: "center",
              color: "#4b5563",
              border: "1px dashed #1a2235",
              borderRadius: "8px",
              fontSize: "13px",
            }}
          >
            No decision events yet. Waiting for agents to commit...
          </div>
        ) : (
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
                  {["Type", "Decision", "Agent", "Detail", "Tx"].map((h) => (
                    <th
                      key={h}
                      style={{
                        padding: "10px 12px",
                        textAlign: "left",
                        fontSize: "11px",
                        fontWeight: 600,
                        color: "#6b7280",
                        letterSpacing: "0.08em",
                        textTransform: "uppercase",
                        fontFamily: "'Space Grotesk', -apple-system, sans-serif",
                      }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {recentEvents.map((event, idx) => (
                  <DecisionEventRow key={`${event.txHash}-${idx}`} event={event} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <style>{`
        @keyframes pulse-success {
          0%, 100% { box-shadow: 0 0 0 0 rgba(16, 185, 129, 0.6); }
          50%       { box-shadow: 0 0 0 6px rgba(16, 185, 129, 0); }
        }
      `}</style>
    </div>
  );
}
