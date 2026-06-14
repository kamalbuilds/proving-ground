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
    <div>
      <div style={{ marginBottom: 26 }}>
        <div
          style={{
            display: "inline-block",
            fontSize: 11,
            fontWeight: 700,
            letterSpacing: "0.08em",
            textTransform: "uppercase",
            color: "#f87171",
            background: "#1f0a0a",
            border: "1px solid #7f1d1d",
            borderRadius: 999,
            padding: "4px 12px",
            marginBottom: 14,
          }}
        >
          Live broadcast overlay
        </div>
        <h1
          style={{
            margin: 0,
            fontSize: 30,
            fontWeight: 800,
            letterSpacing: "-0.03em",
            color: "#f8fafc",
          }}
        >
          Arena · Live
        </h1>
        <p
          style={{
            margin: "10px 0 0",
            fontSize: 14,
            lineHeight: 1.6,
            color: "#94a3b8",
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
