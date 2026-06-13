/**
 * GET /api/score?agentId=<id>
 * Returns full reputation score detail for a single agent.
 * Callable by any agent SDK or external integrations.
 *
 * Response:
 *   { ok: true, data: { compositeScore, rawFeedbackCount, rawFeedbackValue,
 *                       scoredDecisions, meanDecisionScore } }
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { fetchAgentScore } from "@/lib/leaderboard";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const agentIdParam = searchParams.get("agentId");

  if (!agentIdParam) {
    return NextResponse.json(
      { ok: false, error: "agentId query param required" },
      { status: 400 }
    );
  }

  let agentId: bigint;
  try {
    agentId = BigInt(agentIdParam);
  } catch {
    return NextResponse.json(
      { ok: false, error: "agentId must be a valid uint256" },
      { status: 400 }
    );
  }

  try {
    const detail = await fetchAgentScore(agentId);
    return NextResponse.json({
      ok: true,
      data: {
        agentId: agentId.toString(),
        compositeScore: detail.compositeScore.toString(),
        rawFeedbackCount: detail.rawFeedbackCount.toString(),
        rawFeedbackValue: detail.rawFeedbackValue.toString(),
        scoredDecisions: detail.scoredDecisions.toString(),
        meanDecisionScore: detail.meanDecisionScore.toString(),
      },
    });
  } catch (err) {
    console.error("[api/score]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500 }
    );
  }
}
