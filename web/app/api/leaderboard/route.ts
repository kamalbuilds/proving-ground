/**
 * GET /api/leaderboard
 * Returns current ranked leaderboard of all ERC-8004 agents on Mantle Sepolia.
 * Data is fresh on every request (no stale cache in demo mode).
 * All on-chain reads use getLogsWithRetry and bounded getLogs.
 */
import { NextResponse } from "next/server";
import { fetchLeaderboard } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET() {
  try {
    const rows = await fetchLeaderboard();
    // Serialize BigInt values to strings for JSON transport.
    const serialised = rows.map((r) => ({
      agentId: r.agentId.toString(),
      owner: r.owner,
      agentWallet: r.agentWallet,
      tokenURI: r.tokenURI,
      compositeScore: r.compositeScore.toString(),
      rawFeedbackCount: r.rawFeedbackCount.toString(),
      scoredDecisions: r.scoredDecisions.toString(),
      meanDecisionScore: r.meanDecisionScore.toString(),
      rank: r.rank,
    }));
    return NextResponse.json({ ok: true, data: serialised });
  } catch (err) {
    console.error("[api/leaderboard]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500 }
    );
  }
}
