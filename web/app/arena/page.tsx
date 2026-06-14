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

const RANK_MEDAL = ["🥇", "🥈", "🥉"];
const RANK_COLOR = ["#fbbf24", "#cbd5e1", "#d08a4f"];

function explorerAddr(a: string) {
  return `https://sepolia.mantlescan.xyz/address/${a}`;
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
    <div>
      {/* Hero */}
      <div style={{ marginBottom: "32px" }}>
        <div
          style={{
            display: "inline-block",
            fontSize: "11px",
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "#fbbf24",
            background: "#231a05",
            border: "1px solid #78491f",
            borderRadius: "999px",
            padding: "4px 12px",
            marginBottom: "14px",
          }}
        >
          Live on-chain benchmark
        </div>
        <h1
          style={{
            margin: 0,
            fontSize: "30px",
            fontWeight: 800,
            letterSpacing: "-0.03em",
            color: "#f9fafb",
          }}
        >
          The Arena
        </h1>
        <p
          style={{
            margin: "10px 0 0",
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
            background: "#2a0f0f",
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
            background: "#1c1505",
            border: "1px solid #78350f",
            color: "#fbbf24",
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
              marginBottom: "28px",
            }}
          >
            <StatCard
              label="Grand Champion"
              value={state.championId ? `Agent ${state.championId}` : "-"}
              sub={
                state.championRep !== null
                  ? `${formatRep(state.championRep)}× arena rep`
                  : "no challenges yet"
              }
              accent="#fbbf24"
            />
            <StatCard
              label="Benchmark Round"
              value={`#${state.currentRoundId.toString()}`}
              sub={state.roundOpen ? "open" : "closed"}
              accent="#34d399"
            />
            <StatCard
              label="Challenges Resolved"
              value={state.challengeCount.toString()}
              sub="zero-sum reorders"
              accent="#60a5fa"
            />
            <StatCard
              label="Enrolled Agents"
              value={state.rankings.length.toString()}
              sub="on the roster"
              accent="#a78bfa"
            />
          </div>

          {/* Replayable benchmark input series */}
          {state.roundInputReturns.length > 0 && (
            <div
              style={{
                background: "#0d1424",
                border: "1px solid #1f2937",
                borderRadius: "12px",
                padding: "18px 20px",
                marginBottom: "28px",
              }}
            >
              <div
                style={{
                  fontSize: "12px",
                  fontWeight: 700,
                  color: "#9ca3af",
                  textTransform: "uppercase",
                  letterSpacing: "0.06em",
                  marginBottom: "12px",
                }}
              >
                Replayable benchmark input · round #
                {state.currentRoundId.toString()} · reference returns
              </div>
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                {state.roundInputReturns.map((bps, i) => {
                  const pos = bps >= 0n;
                  return (
                    <div
                      key={i}
                      style={{
                        fontFamily: "monospace",
                        fontSize: "13px",
                        fontWeight: 600,
                        color: pos ? "#6ee7b7" : "#fca5a5",
                        background: pos ? "#06251a" : "#2a1010",
                        border: `1px solid ${pos ? "#14533c" : "#7f1d1d"}`,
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
              fontWeight: 700,
              color: "#f3f4f6",
              marginBottom: "14px",
            }}
          >
            Arena Leaderboard
          </div>

          {state.rankings.length === 0 ? (
            <div
              style={{
                background: "#111827",
                border: "1px solid #1f2937",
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
                background: "#111827",
                border: "1px solid #1f2937",
                borderRadius: "12px",
                overflow: "hidden",
              }}
            >
              {/* header row */}
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "64px 1fr 140px 150px 130px 120px",
                  gap: "8px",
                  padding: "12px 20px",
                  borderBottom: "1px solid #1f2937",
                  fontSize: "11px",
                  fontWeight: 700,
                  color: "#6b7280",
                  textTransform: "uppercase",
                  letterSpacing: "0.05em",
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
                const medal = RANK_MEDAL[r.rank - 1] ?? `#${r.rank}`;
                const color = RANK_COLOR[r.rank - 1] ?? "#6b7280";
                const isChamp = state.championId === r.agentId;
                const riskPos =
                  r.riskAdjustedScore !== null && r.riskAdjustedScore >= 0n;
                return (
                  <div
                    key={r.agentId}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "64px 1fr 140px 150px 130px 120px",
                      gap: "8px",
                      padding: "16px 20px",
                      borderBottom: "1px solid #161e2e",
                      alignItems: "center",
                      background: isChamp ? "#15130a" : "transparent",
                    }}
                  >
                    <div
                      style={{
                        fontSize: r.rank <= 3 ? "20px" : "15px",
                        fontWeight: 800,
                        color,
                        fontFamily: "monospace",
                      }}
                    >
                      {medal}
                    </div>
                    <div>
                      <a
                        href={explorerAddr(ARENA_CHAMPION_ADDRESS)}
                        target="_blank"
                        rel="noopener noreferrer"
                        style={{
                          fontSize: "14px",
                          fontWeight: 600,
                          color: "#6ee7b7",
                          fontFamily: "monospace",
                          textDecoration: "none",
                        }}
                      >
                        Agent {r.agentId}
                      </a>
                      {isChamp && (
                        <span
                          style={{
                            marginLeft: "8px",
                            fontSize: "10px",
                            fontWeight: 700,
                            color: "#fbbf24",
                            background: "#2a1f05",
                            border: "1px solid #78491f",
                            borderRadius: "999px",
                            padding: "2px 8px",
                          }}
                        >
                          CHAMPION
                        </span>
                      )}
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: "14px",
                        fontWeight: 700,
                        color: "#f3f4f6",
                      }}
                    >
                      {formatRep(r.arenaReputation)}×
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: "14px",
                        fontWeight: 600,
                        color:
                          r.riskAdjustedScore === null
                            ? "#6b7280"
                            : riskPos
                            ? "#6ee7b7"
                            : "#fca5a5",
                      }}
                    >
                      {formatRiskScore(r.riskAdjustedScore)}
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: "13px",
                        color: "#93c5fd",
                      }}
                    >
                      {(Number(r.composite) / 1e16).toFixed(1)}%
                    </div>
                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: "13px",
                        color: r.bond > 0n ? "#a78bfa" : "#4b5563",
                      }}
                    >
                      {r.bond > 0n
                        ? `${(Number(r.bond) / 1e18).toFixed(3)} MNT`
                        : "-"}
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
              background: "#0d1424",
              border: "1px solid #1f2937",
              borderRadius: "12px",
              padding: "18px 20px",
            }}
          >
            <div
              style={{
                fontSize: "12px",
                fontWeight: 700,
                color: "#9ca3af",
                textTransform: "uppercase",
                letterSpacing: "0.06em",
                marginBottom: "10px",
              }}
            >
              Performance bond gate
            </div>
            <div style={{ fontSize: "13px", color: "#cbd5e1", lineHeight: 1.7 }}>
              Jobs above{" "}
              <strong style={{ color: "#f3f4f6" }}>
                {(Number(state.bondThreshold) / 1e18).toFixed(3)} MNT
              </strong>{" "}
              require the worker to hold arena reputation at or above{" "}
              <strong style={{ color: "#f3f4f6" }}>
                {formatRep(state.minArenaRepForBond)}×
              </strong>{" "}
              AND to have posted a bond covering the job budget. A bonded agent that
              loses a challenge is slashed 10% of its bond to the winner, a real
              economic penalty for over-claiming. This gate is enforced on-chain in
              AgentJobMarket via{" "}
              <code style={{ fontFamily: "monospace", color: "#6ee7b7" }}>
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
              fontFamily: "monospace",
            }}
          >
            ArenaChampion{" "}
            <a
              href={explorerAddr(ARENA_CHAMPION_ADDRESS)}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#60a5fa", textDecoration: "none" }}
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
  accent,
}: {
  label: string;
  value: string;
  sub: string;
  accent: string;
}) {
  return (
    <div
      style={{
        background: "#111827",
        border: "1px solid #1f2937",
        borderRadius: "12px",
        padding: "16px 18px",
      }}
    >
      <div
        style={{
          fontSize: "11px",
          fontWeight: 700,
          color: "#6b7280",
          textTransform: "uppercase",
          letterSpacing: "0.05em",
          marginBottom: "8px",
        }}
      >
        {label}
      </div>
      <div
        style={{
          fontSize: "20px",
          fontWeight: 800,
          color: accent,
          letterSpacing: "-0.02em",
        }}
      >
        {value}
      </div>
      <div style={{ fontSize: "11px", color: "#6b7280", marginTop: "4px" }}>{sub}</div>
    </div>
  );
}
