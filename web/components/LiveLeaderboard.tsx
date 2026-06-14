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
          fontSize: "15px",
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
          fontSize: "15px",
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
          fontSize: "15px",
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
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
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
            }}
          >
            <span
              style={{
                width: 9,
                height: 9,
                borderRadius: "50%",
                background: "#f59e0b",
                boxShadow: "0 0 0 0 rgba(245,158,11,0.7)",
                animation: "lbPulse 1.6s infinite",
                flexShrink: 0,
              }}
            />
            <span style={{ color: "#ef4444" }}>LIVE</span>
          </span>
          <span style={{ fontSize: 13, color: "#6b7280" }}>
            ArenaChampion · Mantle Sepolia · polling {POLL_MS / 1000}s
          </span>
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
          {lastUpdated && (
            <span style={{ fontSize: 12, color: "#4b5563", fontFamily: "'Space Mono', monospace" }}>
              updated {new Date(lastUpdated).toLocaleTimeString()}
            </span>
          )}
          <button
            onClick={() => setPaused((p) => !p)}
            style={{
              fontSize: 12,
              fontWeight: 600,
              color: paused ? "#f59e0b" : "#9ca3af",
              background: "transparent",
              border: "1px solid #243048",
              borderRadius: 6,
              padding: "5px 11px",
              cursor: "pointer",
              fontFamily: "'Space Grotesk', -apple-system, sans-serif",
            }}
          >
            {paused ? "Resume" : "Pause"}
          </button>
        </div>
      </div>

      {err && (
        <div
          style={{
            background: "#1c0a0a",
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
            background: "#1a1200",
            border: "1px solid #78350f",
            color: "#f59e0b",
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
            <Stat label="Grand Champion" value={champ ? `A${champ}` : "—"} isChampion />
            <Stat label="Round" value={`#${data.currentRoundId}`} />
            <Stat
              label="Challenges Resolved"
              value={data.challengeCount}
              live
            />
            <Stat label="Agents on Roster" value={String(data.rankings.length)} />
          </div>

          {/* The live board */}
          <div
            style={{
              background: "#0f1117",
              border: "1px solid #1a2235",
              borderRadius: 14,
              padding: "10px 10px 14px",
            }}
          >
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "52px 1fr 200px 130px 120px",
                gap: 8,
                padding: "10px 16px",
                fontSize: 11,
                fontWeight: 600,
                color: "#6b7280",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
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
                      gridTemplateColumns: "52px 1fr 200px 130px 120px",
                      gap: 8,
                      padding: "15px 16px",
                      alignItems: "center",
                      borderRadius: 10,
                      marginBottom: 4,
                      background: gained
                        ? "rgba(16,185,129,0.08)"
                        : lost
                        ? "rgba(239,68,68,0.08)"
                        : isChamp
                        ? "#1a1200"
                        : "transparent",
                      border: `1px solid ${
                        gained
                          ? "#0f766e"
                          : lost
                          ? "#7f1d1d"
                          : isChamp
                          ? "rgba(245,158,11,0.25)"
                          : "#131820"
                      }`,
                      transition: "background 500ms ease, border-color 500ms ease",
                      willChange: "transform",
                    }}
                  >
                    <RankBox rank={r.rank} />

                    <div style={{ display: "flex", alignItems: "center", gap: 9 }}>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          background: "#1a2235",
                          border: "1px solid #243048",
                          borderRadius: "6px",
                          padding: "2px 8px",
                          fontFamily: "'Space Mono', monospace",
                          fontSize: 13,
                          fontWeight: 600,
                          color: "#f0f0f0",
                        }}
                      >
                        A{r.agentId}
                      </span>
                      {isChamp && (
                        <span
                          style={{
                            fontSize: 10,
                            fontWeight: 700,
                            color: "#f59e0b",
                            background: "#1a1200",
                            border: "1px solid rgba(245,158,11,0.3)",
                            borderRadius: 999,
                            padding: "2px 8px",
                            letterSpacing: "0.06em",
                            textTransform: "uppercase",
                          }}
                        >
                          CHAMPION
                        </span>
                      )}
                    </div>

                    {/* Reputation bar + live delta */}
                    <div>
                      <div style={{ display: "flex", alignItems: "baseline", gap: 8 }}>
                        <span
                          style={{
                            fontFamily: "'Space Mono', monospace",
                            fontSize: 15,
                            fontWeight: 700,
                            color: "#f0f0f0",
                            fontVariantNumeric: "tabular-nums",
                          }}
                        >
                          {repNum.toFixed(4)}x
                        </span>
                        {delta !== undefined && (
                          <span
                            style={{
                              fontFamily: "'Space Mono', monospace",
                              fontSize: 12,
                              fontWeight: 700,
                              color: gained ? "#10b981" : "#ef4444",
                            }}
                          >
                            {gained ? "+" : ""}
                            {(Number(delta) / 1e18).toFixed(4)}
                          </span>
                        )}
                      </div>
                      <div
                        style={{
                          marginTop: 6,
                          height: 5,
                          borderRadius: 3,
                          background: "#1a2235",
                          overflow: "hidden",
                        }}
                      >
                        <div
                          style={{
                            width: `${barPct}%`,
                            height: "100%",
                            borderRadius: 3,
                            background: isChamp
                              ? "linear-gradient(90deg, #d97706, #f59e0b)"
                              : "linear-gradient(90deg, #243048, #4b5563)",
                            transition: "width 650ms cubic-bezier(0.22,1,0.36,1)",
                          }}
                        />
                      </div>
                    </div>

                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: 14,
                        fontWeight: 600,
                        color:
                          r.riskAdjustedScore === null
                            ? "#4b5563"
                            : riskPos
                            ? "#10b981"
                            : "#ef4444",
                        fontVariantNumeric: "tabular-nums",
                      }}
                    >
                      {fmtRisk(r.riskAdjustedScore)}
                    </div>

                    <div
                      style={{
                        textAlign: "right",
                        fontFamily: "'Space Mono', monospace",
                        fontSize: 13,
                        fontWeight: 600,
                        color: bondMnt > 0 ? "#f59e0b" : "#4b5563",
                        fontVariantNumeric: "tabular-nums",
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
              background: "#0f1117",
              border: "1px solid #1a2235",
              borderRadius: 12,
              padding: "16px 20px",
              fontSize: 13,
              color: "#9ca3af",
              lineHeight: 1.7,
            }}
          >
            <span
              style={{
                fontSize: 11,
                fontWeight: 600,
                letterSpacing: "0.08em",
                textTransform: "uppercase",
                color: "#6b7280",
              }}
            >
              Rank-gated job market
            </span>
            {" · "}
            Jobs above{" "}
            <strong style={{ color: "#f0f0f0" }}>{mntFromWei(data.bondThreshold).toFixed(3)} MNT</strong>{" "}
            require the worker to hold arena reputation at or above{" "}
            <strong style={{ color: "#f0f0f0" }}>{repToNum(data.minArenaRepForBond).toFixed(2)}x</strong>{" "}
            and a posted performance bond covering the budget. The bond is slashed
            10% to the winner on a lost challenge. Enforced on-chain via{" "}
            <code style={{ fontFamily: "'Space Mono', monospace" }}>arena.bondCovers(agentId, budget)</code>.
          </div>

          <div
            style={{
              marginTop: 16,
              fontSize: 11,
              color: "#4b5563",
              fontFamily: "'Space Mono', monospace",
            }}
          >
            ArenaChampion{" "}
            <a
              href={`https://sepolia.mantlescan.xyz/address/${data.arenaAddress}`}
              target="_blank"
              rel="noopener noreferrer"
              style={{ color: "#6b7280", textDecoration: "none" }}
            >
              {data.arenaAddress}
            </a>
          </div>
        </>
      )}

      <style>{`
        @keyframes lbPulse {
          0%   { box-shadow: 0 0 0 0 rgba(245,158,11,0.7); }
          70%  { box-shadow: 0 0 0 8px rgba(245,158,11,0); }
          100% { box-shadow: 0 0 0 0 rgba(245,158,11,0); }
        }
      `}</style>
    </div>
  );
}

function Stat({
  label,
  value,
  isChampion,
  live,
}: {
  label: string;
  value: string;
  isChampion?: boolean;
  live?: boolean;
}) {
  return (
    <div
      style={{
        background: "#131820",
        border: "1px solid #1a2235",
        borderRadius: 12,
        padding: "14px 16px",
      }}
    >
      <div
        style={{
          fontSize: 10,
          fontWeight: 600,
          color: "#6b7280",
          textTransform: "uppercase",
          letterSpacing: "0.08em",
          marginBottom: 7,
          display: "flex",
          alignItems: "center",
          gap: 6,
          fontVariant: "small-caps",
        }}
      >
        {label}
        {live && (
          <span
            style={{
              width: 6,
              height: 6,
              borderRadius: "50%",
              background: "#10b981",
              animation: "lbPulse 1.6s infinite",
              flexShrink: 0,
            }}
          />
        )}
      </div>
      <div
        style={{
          fontSize: 20,
          fontWeight: 700,
          color: isChampion ? "#f59e0b" : "#f0f0f0",
          letterSpacing: "-0.02em",
          fontFamily: "'Space Mono', monospace",
          fontVariantNumeric: "tabular-nums",
        }}
      >
        {value}
      </div>
    </div>
  );
}
