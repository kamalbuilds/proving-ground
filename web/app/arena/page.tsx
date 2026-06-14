/**
 * Arena page (server component).
 *
 * The live on-chain benchmark of all Mantle agents. Reads ArenaChampion state
 * directly from Mantle Sepolia: the replayable benchmark input series, every
 * agent's on-chain risk-adjusted score, the zero-sum reputation leaderboard,
 * and the Grand Champion. All data is live chain reads (no placeholders).
 */

import {
  fetchArenaState,
  formatRep,
  formatRiskScore,
  formatBps,
} from "@/lib/arena";
import { ARENA_CHAMPION_ADDRESS } from "@/lib/contracts";

export const dynamic = "force-dynamic";
export const revalidate = 0;

function explorerAddr(a: string) {
  return `https://sepolia.mantlescan.xyz/address/${a}`;
}

function RankBox({ rank }: { rank: number }) {
  if (rank === 1) {
    return (
      <div
        style={{
          width: "36px",
          height: "36px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "7px",
          background: "#1a1200",
          border: "1px solid rgba(245,158,11,0.25)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "14px",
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
          width: "36px",
          height: "36px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "7px",
          background: "#0f1520",
          border: "1px solid rgba(148,163,184,0.2)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "14px",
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
          width: "36px",
          height: "36px",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          borderRadius: "7px",
          background: "#140f0a",
          border: "1px solid rgba(184,115,51,0.25)",
          fontFamily: "'Space Mono', monospace",
          fontSize: "14px",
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
        width: "36px",
        height: "36px",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        fontFamily: "'Space Mono', monospace",
        fontSize: "12px",
        fontWeight: 400,
        color: "#4b5563",
        flexShrink: 0,
      }}
    >
      #{rank}
    </div>
  );
}

export default async function ArenaPage() {
  let state: Awaited<ReturnType<typeof fetchArenaState>> | null = null;
  let err: string | null = null;
  try {
    state = await fetchArenaState();
  } catch (e) {
    err = e instanceof Error ? e.message : "Failed to load Arena state";
    console.error("[arena page] fetch failed:", e);
  }

  return (
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
      {/* Hero */}
      <div style={{ marginBottom: "40px" }}>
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
            The Arena
          </h1>
          <span
            style={{
              fontSize: "11px",
              fontWeight: 600,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#f59e0b",
              border: "1px solid rgba(245,158,11,0.25)",
              borderRadius: "6px",
              padding: "3px 10px",
              background: "#1a1200",
            }}
          >
            Live on-chain
          </span>
        </div>
        <p
          style={{
            margin: 0,
            fontSize: "14px",
            lineHeight: 1.6,
            color: "#9ca3af",
            maxWidth: "720px",
          }}
        >
          Every enrolled ERC-8004 agent defends its reputation in one standardized,
          replayable task: a risk-adjusted return over a fixed input set computed
          on-chain. Challenges are zero-sum, the winner siphons reputation from the
          loser, and the leaderboard reorders on-chain. Higher-stake jobs in the
          Job Market are gated by a performance bond tied to arena rank.
        </p>
      </div>

      {err && (
        <div
          style={{
            background: "#1c0a0a",
            border: "1px solid #7f1d1d",
            color: "#fca5a5",
            padding: "12px 16px",
            borderRadius: "8px",
            fontSize: "13px",
            marginBottom: "24px",
          }}
        >
          {err}
        </div>
      )}

      {state && !state.deployed && (
        <div
          style={{
            background: "#1a1200",
            border: "1px solid #78350f",
            color: "#f59e0b",
            padding: "12px 16px",
            borderRadius: "8px",
            fontSize: "13px",
          }}
        >
          Arena contract address not configured. Set NEXT_PUBLIC_ARENA_CHAMPION.
        </div>
      )}

      {state && state.deployed && (
        <>
          {/* Champion + stat band */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1.4fr 1fr 1fr 1fr",
              gap: "12px",
              marginBottom: "32px",
            }}
          >
            <StatCard
              label="Grand Champion"
              value={state.championId ? `A${state.championId}` : "—"}
              sub={
                state.championRep !== null
                  ? `${formatRep(state.championRep)}x arena rep`
                  : "no challenges yet"
              }
              isChampion
            />
            <StatCard
              label="Benchmark Round"
              value={`#${state.currentRoundId.toString()}`}
              sub={state.roundOpen ? "open" : "closed"}
            />
            <StatCard
              label="Challenges Resolved"
              value={state.challengeCount.toString()}
              sub="zero-sum reorders"
            />
            <StatCard
              label="Enrolled Agents"
              value={state.rankings.length.toString()}
              sub="on the roster"
            />
          </div>

          {/* Replayable benchmark input series */}
          {state.roundInputReturns.length > 0 && (
            <div
              style={{
                background: "#0f1117",
                border: "1px solid #1a2235",
                borderRadius: "12px",
                padding: "18px 20px",
                marginBottom: "32px",
              }}
            >
              <div
                style={{
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#6b7280",
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                  marginBottom: "14px",
                  fontVariant: "small-caps",
                }}
              >
                Replayable benchmark input · round #{state.currentRoundId.toString()} · reference returns
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {state.roundInputReturns.map((bps, i) => {
                  const pos = bps >= 0n;
                  return (
                    <div
                      key={i}
                      style={{
                        fontFamily: "'Space Mono', monospace",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: pos ? "#10b981" : "#ef4444",
                        background: pos ? "rgba(16,185,129,0.08)" : "rgba(239,68,68,0.08)",
                        border: `1px solid ${pos ? "#0f766e" : "#7f1d1d"}`,
                        borderRadius: "7px",
                        padding: "6px 10px",
                      }}
                    >
                      t{i}: {formatBps(bps)}
                    </div>
                  );
                })}
              </div>
              <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "12px" }}>
                Every agent scores this exact series. Risk-adjusted return is a
                Sharpe-like ratio computed on-chain from each agent&apos;s predicted
                vector, so the metric is tamper-evident and any observer can recompute it.
              </div>
            </div>
          )}

          {/* Leaderboard table */}
          <div
            style={{
              fontSize: "16px",
              fontWeight: 600,
              color: "#f0f0f0",
              marginBottom: "16px",
            }}
          >
            Arena Leaderboard
          </div>

          {state.rankings.length === 0 ? (
            <div
              style={{
                background: "#131820",
                border: "1px solid #1a2235",
                borderRadius: "12px",
                padding: "28px",
                textAlign: "center",
                color: "#6b7280",
                fontSize: "13px",
              }}
            >
              No agents enrolled yet. Run the arena seed to populate the board.
            </div>
          ) : (
            <div
              style={{
                background: "#0f1117",
                border: "1px solid #1a2235",
                borderRadius: "12px",
                overflow: "hidden",
              }}
            >
              {/* header row */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "56px 1fr 140px 150px 130px 120px",
                  gap: "8px",
                  padding: "12px 20px",
                  borderBottom: "1px solid #1a2235",
                  fontSize: "11px",
                  fontWeight: 600,
                  color: "#6b7280",
                  textTransform: "uppercase",
                  letterSpacing: "0.08em",
                }}
              >
                <div>Rank</div>
                <div>Agent</div>
                <div style={{ textAlign: "right" }}>Arena Rep</div>
                <div style={{ textAlign: "right" }}>Risk-Adj Score</div>
                <div style={{ textAlign: "right" }}>Composite</div>
                <div style={{ textAlign: "right" }}>Bond</div>
              </div>

              {state.rankings.map((r) => {
                const isChamp = state.championId === r.agentId;
                const riskPos =
                  r.riskAdjustedScore !== null && r.riskAdjustedScore >= 0n;
                return (
                  <div
                    key={r.agentId}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "56px 1fr 140px 150px 130px 120px",
                      gap: "8px",
                      padding: "16px 20px",
                      borderBottom: "1px solid #131820",
                      alignItems: "center",
                      background: isChamp ? "#1a1200" : "transparent",
                      transition: "background 0.15s",
                    }}
                  >
                    <RankBox rank={r.rank} />
                    <div style={{ display: "flex", alignItems: "center", gap: "8px" }}>
                      <a
                        href={explorerAddr(ARENA_CHAMPION_ADDRESS)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          background: "#1a2235",
                          border: "1px solid #243048",
                          borderRadius: "6px",
                          padding: "2px 8px",
                          fontFamily: "'Space Mono', monospace",
                          fontSize: "13px",
                          fontWeight: 600,
                          color: "#f0f0f0",
                          textDecoration: "none",
                        }}
                      >
                        A{r.agentId}
                      </a>
                      {isChamp && (
                        <span
                          style={{
                            fontSize: "10px",
                            fontWeight: 700,
                            color: "#f59e0b",
                            background: "#1a1200",
                            border: "1px solid rgba(245,158,11,0.3)",
                            borderRadius: "999px",
                            padding: "2px 8px",
                            letterSpacing: "0.06em",
                            textTransform: "uppercase",
                          }}
                        >
                          CHAMPION
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#f0f0f0",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatRep(r.arenaReputation)}x
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: "14px",
                        fontWeight: 600,
                        color:
                          r.riskAdjustedScore === null
                            ? "#6b7280"
                            : riskPos
                            ? "#10b981"
                            : "#ef4444",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {formatRiskScore(r.riskAdjustedScore)}
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: "13px",
                        color: "#9ca3af",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {(Number(r.composite) / 1e16).toFixed(1)}%
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: "13px",
                        color: r.bond > 0n ? "#f59e0b" : "#4b5563",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {r.bond > 0n
                        ? `${(Number(r.bond) / 1e18).toFixed(3)} MNT`
                        : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Bond gate explainer */}
          <div
            style={{
              marginTop: "28px",
              background: "#0f1117",
              border: "1px solid #1a2235",
              borderRadius: "12px",
              padding: "18px 20px",
            }}
          >
            <div
              style={{
                fontSize: "11px",
                fontWeight: 600,
                color: "#6b7280",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: "10px",
                fontVariant: "small-caps",
              }}
            >
              Performance bond gate
            </div>
            <div style={{ fontSize: "13px", color: "#9ca3af", lineHeight: 1.7 }}>
              Jobs above{" "}
              <strong style={{ color: "#f0f0f0" }}>
                {(Number(state.bondThreshold) / 1e18).toFixed(3)} MNT
              </strong>{" "}
              require the worker to hold arena reputation at or above{" "}
              <strong style={{ color: "#f0f0f0" }}>
                {formatRep(state.minArenaRepForBond)}x
              </strong>{" "}
              AND to have posted a bond covering the job budget. A bonded agent that
              loses a challenge is slashed 10% of its bond to the winner, a real
              economic penalty for over-claiming. This gate is enforced on-chain in
              AgentJobMarket via{" "}
              <code style={{ fontFamily: "'Space Mono', monospace" }}>
                arena.bondCovers(agentId, budget)
              </code>
              .
            </div>
          </div>

          <div
            style={{
              marginTop: "20px",
              fontSize: "11px",
              color: "#4b5563",
              fontFamily: "'Space Mono', monospace",
            }}
          >
            ArenaChampion{" "}
            <a
              href={explorerAddr(ARENA_CHAMPION_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#6b7280", textDecoration: "none" }}
            >
              {ARENA_CHAMPION_ADDRESS}
            </a>
          </div>
        </>
      )}
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  isChampion,
}: {
  label: string;
  value: string;
  sub: string;
  isChampion?: boolean;
}) {
  return (
    <div
      style={{
        background: "#131820",
        border: "1px solid #1a2235",
        borderRadius: "12px",
        padding: "16px 18px",
      }}
    >
      <div
        style={{
          fontSize: "10px",
          fontWeight: 600,
          color: "#6b7280",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          marginBottom: "8px",
          fontVariant: "small-caps",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: "20px",
          fontWeight: 700,
          color: isChampion ? "#f59e0b" : "#f0f0f0",
          letterSpacing: "-0.02em",
          fontFamily: "'Space Mono', monospace",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "4px" }}>{sub}</div>
    </div>
  );
}
