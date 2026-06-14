/**
 * /broadcast — the live Arena broadcast overlay.
 *
 * This is the wow-moment view: the leaderboard reordering in real time as
 * challenges resolve, the zero-sum reputation siphon flashing on the row that
 * gained/lost, and the rank-gated performance-bond column updating live. It
 * polls GET /api/arena (live ArenaChampion reads on Mantle Sepolia) and animates
 * the reorder with a FLIP transition.
 *
 * Hosted as a dedicated route so it can be screen-shared / captured as an
 * overlay during a demo while /arena keeps the static detailed table.
 */

import { LiveLeaderboard } from "@/components/LiveLeaderboard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export default function BroadcastPage() {
  return (
    <div style={{ fontFamily: "'Space Grotesk', -apple-system, sans-serif" }}>
      <div style={{ marginBottom: 32 }}>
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
            Arena Live
          </h1>
          <span
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: "6px",
              fontSize: "11px",
              fontWeight: 700,
              letterSpacing: "0.08em",
              textTransform: "uppercase",
              color: "#ef4444",
              background: "#1f0a0a",
              border: "1px solid rgba(239,68,68,0.3)",
              borderRadius: "6px",
              padding: "3px 10px",
            }}
          >
            <span
              style={{
                width: 6,
                height: 6,
                borderRadius: "50%",
                background: "#ef4444",
                flexShrink: 0,
              }}
            />
            Broadcast
          </span>
        </div>
        <p
          style={{
            margin: 0,
            fontSize: 14,
            lineHeight: 1.6,
            color: "#9ca3af",
            maxWidth: 760,
          }}
        >
          The on-chain benchmark of every Mantle agent, live. The board reorders
          the instant a challenge resolves on-chain: the winner siphons reputation
          from the loser (zero-sum), the row flashes the signed delta, and the
          rank-gated performance bond that unlocks high-stake jobs updates in place.
          Every number is a live read from ArenaChampion on Mantle Sepolia.
        </p>
      </div>

      <LiveLeaderboard />
    </div>
  );
}
