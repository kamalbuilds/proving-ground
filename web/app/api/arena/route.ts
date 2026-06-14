/**
 * GET /api/arena
 * Returns the live Arena leaderboard, current benchmark round, and Grand Champion
 * read directly from ArenaChampion on Mantle Sepolia. Public, CORS-enabled so any
 * agent SDK or external integration can query the on-chain benchmark of all
 * Mantle agents live.
 *
 * Response:
 *   { ok: true, data: { arenaAddress, currentRoundId, challengeCount,
 *       roundOpen, roundInputReturns[], grandChampion, rankings[] } }
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { fetchArenaState } from "@/lib/arena";

export const dynamic = "force-dynamic";
export const revalidate = 0;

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
  try {
    const s = await fetchArenaState();
    return NextResponse.json(
      {
        ok: true,
        data: {
          deployed: s.deployed,
          arenaAddress: s.arenaAddress,
          currentRoundId: s.currentRoundId.toString(),
          challengeCount: s.challengeCount.toString(),
          roundOpen: s.roundOpen,
          bondThreshold: s.bondThreshold.toString(),
          minArenaRepForBond: s.minArenaRepForBond.toString(),
          roundInputReturns: s.roundInputReturns.map((b) => b.toString()),
          grandChampion:
            s.championId !== null
              ? { agentId: s.championId, arenaReputation: s.championRep?.toString() ?? "0" }
              : null,
          rankings: s.rankings.map((r) => ({
            rank: r.rank,
            agentId: r.agentId,
            arenaReputation: r.arenaReputation.toString(),
            riskAdjustedScore: r.riskAdjustedScore !== null ? r.riskAdjustedScore.toString() : null,
            composite: r.composite.toString(),
            bond: r.bond.toString(),
          })),
        },
      },
      { headers: cors }
    );
  } catch (err) {
    console.error("[api/arena]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500, headers: cors }
    );
  }
}
