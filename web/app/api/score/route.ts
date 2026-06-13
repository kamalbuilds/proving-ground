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

/**
 * CORS allowlist for the public score endpoint.
 *
 * This endpoint is meant to be callable cross-origin by other agents/SDKs, so it
 * needs CORS headers. To avoid a blanket wildcard, the allowed origins are read
 * from CORS_ALLOWED_ORIGINS (comma-separated). When that env var is unset, the
 * endpoint falls back to "*" (read-only public data, no credentials, no secrets).
 * Set CORS_ALLOWED_ORIGINS in production to restrict to known consumer origins.
 */
function allowedOrigins(): string[] {
  return (process.env.CORS_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((o) => o.trim())
    .filter(Boolean);
}

function corsHeaders(req: NextRequest): Record<string, string> {
  const list = allowedOrigins();
  const origin = req.headers.get("origin");

  let allowOrigin = "*";
  if (list.length > 0) {
    // Echo the request origin only if it is on the allowlist; otherwise deny by
    // returning the first allowed origin (browsers block the mismatched response).
    allowOrigin = origin && list.includes(origin) ? origin : list[0];
  }

  return {
    "Access-Control-Allow-Origin": allowOrigin,
    "Access-Control-Allow-Methods": "GET, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}

export async function OPTIONS(req: NextRequest) {
  return new NextResponse(null, { status: 204, headers: corsHeaders(req) });
}

export async function GET(req: NextRequest) {
  const cors = corsHeaders(req);
  const { searchParams } = new URL(req.url);
  const agentIdParam = searchParams.get("agentId");

  if (!agentIdParam) {
    return NextResponse.json(
      { ok: false, error: "agentId query param required" },
      { status: 400, headers: cors }
    );
  }

  let agentId: bigint;
  try {
    agentId = BigInt(agentIdParam);
  } catch {
    return NextResponse.json(
      { ok: false, error: "agentId must be a valid uint256" },
      { status: 400, headers: cors }
    );
  }

  try {
    const detail = await fetchAgentScore(agentId);
    return NextResponse.json(
      {
        ok: true,
        data: {
          agentId: agentId.toString(),
          compositeScore: detail.compositeScore.toString(),
          rawFeedbackCount: detail.rawFeedbackCount.toString(),
          rawFeedbackValue: detail.rawFeedbackValue.toString(),
          scoredDecisions: detail.scoredDecisions.toString(),
          meanDecisionScore: detail.meanDecisionScore.toString(),
        },
      },
      { headers: cors }
    );
  } catch (err) {
    console.error("[api/score]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500, headers: cors }
    );
  }
}
