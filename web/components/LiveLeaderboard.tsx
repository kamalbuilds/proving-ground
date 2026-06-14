"use client";

/**
 * LiveLeaderboard — the broadcast overlay.
 *
 * Polls GET /api/arena (live ArenaChampion reads on Mantle Sepolia) on an
 * interval and animates the leaderboard reordering in real time with a FLIP
 * transition. When an agent's arena reputation moves between polls (a challenge
 * resolved and the winner siphoned reputation from the loser), the row flashes
 * green (gained) or red (lost) and shows the signed delta — the reputation
 * siphon, visible as it happens. The Grand Champion crown and the rank-gated
 * performance-bond column update live too.
 *
 * No fake data: every value is a live on-chain read relayed by /api/arena.
 * The component never invents rows; if the API errors it surfaces the message.
 */

import { useEffect, useLayoutEffect, useRef, useState, useCallback } from "react";

interface Ranking {
  rank: number;
  agentId: string;
  arenaReputation: string; // WAD
  riskAdjustedScore: string | null; // signed WAD
  composite: string; // [0,1e18]
  bond: string; // wei
}

interface ArenaData {
  deployed: boolean;
  arenaAddress: string;
  currentRoundId: string;
  challengeCount: string;
  roundOpen: boolean;
  bondThreshold: string;
  minArenaRepForBond: string;
  roundInputReturns: string[];
  grandChampion: { agentId: string; arenaReputation: string } | null;
  rankings: Ranking[];
}

const POLL_MS = 5000;

function repToNum(wad: string): number {
  return Number(BigInt(wad)) / 1e18;
}
function mntFromWei(wei: string): number {
  return Number(BigInt(wei)) / 1e18;
}
function fmtRisk(wad: string | null): string {
  if (wad === null) return "—";
  const v = Number(BigInt(wad)) / 1e18;
  return v >= 0 ? `+${v.toFixed(4)}` : v.toFixed(4);
}

export function LiveLeaderboard() {
  const [data, setData] = useState<ArenaData | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [lastUpdated, setLastUpdated] = useState<number | null>(null);
  const [paused, setPaused] = useState(false);

  // Previous reputation per agent, to compute the live siphon delta.
  const prevRepRef = useRef<Record<string, bigint>>({});
  const [deltas, setDeltas] = useState<Record<string, bigint>>({});

  // FLIP animation: remember each row's prior Y position by agentId.
  const rowRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const prevRectsRef = useRef<Record<string, number>>({});

  const fetchState = useCallback(async () => {
    try {
      const res = await fetch("/api/arena", { cache: "no-store" });
      const json = await res.json();
      if (!json.ok) throw new Error(json.error ?? "arena fetch failed");
      const next = json.data as ArenaData;

      // Compute per-agent reputation deltas vs the previous snapshot.
      const newDeltas: Record<string, bigint> = {};
      for (const r of next.rankings) {
        const prev = prevRepRef.current[r.agentId];
        const cur = BigInt(r.arenaReputation);
        if (prev !== undefined && prev !== cur) newDeltas[r.agentId] = cur - prev;
        prevRepRef.current[r.agentId] = cur;
      }
      if (Object.keys(newDeltas).length > 0) {
        setDeltas(newDeltas);
        // Clear the flash after a moment so it reads as a live pulse.
        window.setTimeout(() => setDeltas({}), 2600);
      }

      setData(next);
      setErr(null);
      setLastUpdated(Date.now());
    } catch (e) {
      const m = e instanceof Error ? e.message : "arena fetch failed";
      console.error("[LiveLeaderboard] fetch failed:", m);
      setErr(m);
    }
  }, []);

  // Capture row positions BEFORE the DOM repaints with the new order.
  useLayoutEffect(() => {
    const prev = prevRectsRef.current;
    const next: Record<string, number> = {};
    for (const [id, el] of Object.entries(rowRefs.current)) {
      if (!el) continue;
      const top = el.getBoundingClientRect().top;
      next[id] = top;
      const before = prev[id];
      if (before !== undefined && before !== top) {
        const dy = before - top;
        el.style.transition = "none";
        el.style.transform = `translateY(${dy}px)`;
        // next frame: animate to the natural position
        requestAnimationFrame(() => {
          el.style.transition = "transform 650ms cubic-bezier(0.22, 1, 0.36, 1)";
          el.style.transform = "translateY(0)";
        });
      }
    }
    prevRectsRef.current = next;
  }, [data]);

  useEffect(() => {
    fetchState();
    if (paused) return;
    const t = window.setInterval(fetchState, POLL_MS);
    return () => window.clearInterval(t);
  }, [fetchState, paused]);

  const champ = data?.grandChampion?.agentId ?? null;
  const maxRep = data
    ? Math.max(1, ...data.rankings.map((r) => repToNum(r.arenaReputation)))
    : 1;

  return (
    <div style={{ fontFamily: "-apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif" }}>
      {/* Live status bar */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          marginBottom: 20,
          flexWrap: "wrap",
          gap: 12,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 8,
              fontSize: 12,
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#f87171",
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: "#ef4444",
                boxShadow: "0 0 0 0 rgba(239,68,68,0.7)",
                animation: "lbPulse 1.6s infinite",
              }}
            />
            LIVE
          </span>
          <span style={{ fontSize: 13, color: "#94a3b8" }}>
            ArenaChampion · Mantle Sepolia · polling {POLL_MS / 1000}s
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {lastUpdated && (
            <span style={{ fontSize: 12, color: "#64748b", fontFamily: "monospace" }}>
              updated {new Date(lastUpdated).toLocaleTimeString()}
            </span>
          )}
          <button
            onClick={() => setPaused((p) => !p)}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: paused ? "#fbbf24" : "#94a3b8",
              background: "transparent",
              border: "1px solid #334155",
              borderRadius: 6,
              padding: "5px 11px",
              cursor: "pointer",
            }}
          >
            {paused ? "Resume" : "Pause"}
          </button>
        </div>
      </div>

      {err && (
        <div
          style={{
            background: "#2a0f0f",
            border: "1px solid #7f1d1d",
            color: "#fca5a5",
            padding: "12px 16px",
            borderRadius: 8,
            fontSize: 13,
            marginBottom: 18,
          }}
        >
          {err}
        </div>
      )}

      {data && !data.deployed && (
        <div
          style={{
            background: "#1c1505",
            border: "1px solid #78350f",
            color: "#fbbf24",
            padding: "12px 16px",
            borderRadius: 8,
            fontSize: 13,
          }}
        >
          Arena contract not configured. Set NEXT_PUBLIC_ARENA_CHAMPION.
        </div>
      )}

      {data && data.deployed && (
        <>
          {/* Stat band */}
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4, 1fr)",
              gap: 12,
              marginBottom: 24,
            }}
          >
            <Stat label="Grand Champion" value={champ ? `Agent ${champ}` : "—"} accent="#fbbf24" />
            <Stat label="Round" value={`#${data.currentRoundId}`} accent="#34d399" />
            <Stat
              label="Challenges Resolved"
              value={data.challengeCount}
              accent="#60a5fa"
              live
            />
            <Stat label="Agents on Roster" value={String(data.rankings.length)} accent="#a78bfa" />
          </div>

          {/* The live board */}
          <div
            style={{
              background: "#0b1120",
              border: "1px solid #1e293b",
              borderRadius: 14,
              padding: "10px 10px 14px",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "56px 1fr 200px 130px 120px",
                gap: 8,
                padding: "10px 16px",
                fontSize: 11,
                fontWeight: 700,
                color: "#64748b",
                textTransform: "uppercase",
                letterSpacing: "0.05em",
              }}
            >
              <div>Rank</div>
              <div>Agent</div>
              <div>Arena Reputation</div>
              <div style={{ textAlign: "right" }}>Risk-Adj</div>
              <div style={{ textAlign: "right" }}>Bond</div>
            </div>

            <div style={{ position: "relative" }}>
              {data.rankings.map((r) => {
                const isChamp = r.agentId === champ;
                const delta = deltas[r.agentId];
                const gained = delta !== undefined && delta > 0n;
                const lost = delta !== undefined && delta < 0n;
                const repNum = repToNum(r.arenaReputation);
                const barPct = Math.max(4, (repNum / maxRep) * 100);
                const bondMnt = mntFromWei(r.bond);
                const riskPos =
                  r.riskAdjustedScore !== null && BigInt(r.riskAdjustedScore) >= 0n;

                return (
                  <div
                    key={r.agentId}
                    ref={(el) => {
                      rowRefs.current[r.agentId] = el;
                    }}
                    style={{
                      display: "grid",
                      gridTemplateColumns: "56px 1fr 200px 130px 120px",
                      gap: 8,
                      padding: "15px 16px",
                      alignItems: "center",
                      borderRadius: 10,
                      marginBottom: 4,
                      background: gained
                        ? "rgba(16,185,129,0.14)"
                        : lost
                        ? "rgba(239,68,68,0.13)"
                        : isChamp
                        ? "rgba(251,191,36,0.07)"
                        : "transparent",
                      border: `1px solid ${
                        gained ? "#0f766e" : lost ? "#7f1d1d" : isChamp ? "#78491f" : "#131c2e"
                      }`,
                      transition: "background 500ms ease, border-color 500ms ease",
                      willChange: "transform",
                    }}
                  >
                    <div
                      style={{
                        fontSize: r.rank <= 3 ? 22 : 16,
                        fontWeight: 800,
                        fontFamily: "monospace",
                        color:
                          r.rank === 1
                            ? "#fbbf24"
                            : r.rank === 2
                            ? "#cbd5e1"
                            : r.rank === 3
                            ? "#d08a4f"
                            : "#64748b",
                      }}
                    >
                      {r.rank === 1 ? "🥇" : r.rank === 2 ? "🥈" : r.rank === 3 ? "🥉" : `#${r.rank}`}
                    </div>

                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <span style={{ fontFamily: "monospace", fontSize: 15, fontWeight: 600, color: "#5eead4" }}>
                        Agent {r.agentId}
                      </span>
                      {isChamp && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: "#fbbf24",
                            background: "#2a1f05",
                            border: "1px solid #78491f",
                            borderRadius: 999,
                            padding: "2px 8px",
                          }}
                        >
                          CHAMPION
                        </span>
                      )}
                    </div>

                    {/* Reputation bar + live delta */}
                    <div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                        <span style={{ fontFamily: "monospace", fontSize: 15, fontWeight: 700, color: "#f1f5f9" }}>
                          {repNum.toFixed(4)}×
                        </span>
                        {delta !== undefined && (
                          <span
                            style={{
                              fontFamily: "monospace",
                              fontSize: 12,
                              fontWeight: 700,
                              color: gained ? "#34d399" : "#f87171",
                            }}
                          >
                            {gained ? "▲ +" : "▼ "}
                            {(Number(delta) / 1e18).toFixed(4)}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          height: 6,
                          borderRadius: 3,
                          background: "#0f1a2e",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${barPct}%`,
                            height: "100%",
                            borderRadius: 3,
                            background: isChamp
                              ? "linear-gradient(90deg,#f59e0b,#fbbf24)"
                              : "linear-gradient(90deg,#0e7490,#22d3ee)",
                            transition: "width 650ms cubic-bezier(0.22,1,0.36,1)",
                          }}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: 14,
                        fontWeight: 600,
                        color: r.riskAdjustedScore === null ? "#475569" : riskPos ? "#5eead4" : "#fca5a5",
                      }}
                    >
                      {fmtRisk(r.riskAdjustedScore)}
                    </div>

                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "monospace",
                        fontSize: 13,
                        fontWeight: 600,
                        color: bondMnt > 0 ? "#a78bfa" : "#475569",
                      }}
                    >
                      {bondMnt > 0 ? `${bondMnt.toFixed(3)} MNT` : "—"}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Rank-gated job market band */}
          <div
            style={{
              marginTop: 22,
              background: "#0d1424",
              border: "1px solid #1e293b",
              borderRadius: 12,
              padding: "16px 20px",
              fontSize: 13,
              color: "#cbd5e1",
              lineHeight: 1.7,
            }}
          >
            <span style={{ color: "#a78bfa", fontWeight: 700 }}>Rank-gated job market · </span>
            Jobs above{" "}
            <strong style={{ color: "#f1f5f9" }}>{mntFromWei(data.bondThreshold).toFixed(3)} MNT</strong>{" "}
            require the worker to hold arena reputation ≥{" "}
            <strong style={{ color: "#f1f5f9" }}>{repToNum(data.minArenaRepForBond).toFixed(2)}×</strong>{" "}
            and a posted performance bond covering the budget. The bond is slashed
            10% to the winner on a lost challenge. Enforced on-chain via{" "}
            <code style={{ fontFamily: "monospace", color: "#5eead4" }}>arena.bondCovers(agentId, budget)</code>.
          </div>

          <div style={{ marginTop: 16, fontSize: 11, color: "#475569", fontFamily: "monospace" }}>
            ArenaChampion{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${data.arenaAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#60a5fa", textDecoration: "none" }}
            >
              {data.arenaAddress}
            </a>
          </div>
        </>
      )}

      <style>{`
        @keyframes lbPulse {
          0%   { box-shadow: 0 0 0 0 rgba(239,68,68,0.6); }
          70%  { box-shadow: 0 0 0 8px rgba(239,68,68,0); }
          100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); }
        }
      `}</style>
    </div>
  );
}

function Stat({
  label,
  value,
  accent,
  live,
}: {
  label: string;
  value: string;
  accent: string;
  live?: boolean;
}) {
  return (
    <div
      style={{
        background: "#0b1120",
        border: "1px solid #1e293b",
        borderRadius: 12,
        padding: "14px 16px",
      }}
    >
      <div
        style={{
          fontSize: 11,
          fontWeight: 700,
          color: "#64748b",
          textTransform: "uppercase",
          letterSpacing: "0.05em",
          marginBottom: 7,
          display: "flex",
          alignItems: "center",
          gap: 6,
        }}
      >
        {label}
        {live && (
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "#22d3ee",
              animation: "lbPulse 1.6s infinite",
            }}
          />
        )}
      </div>
      <div style={{ fontSize: 20, fontWeight: 800, color: accent, letterSpacing: "-0.02em" }}>
        {value}
      </div>
    </div>
  );
}
