/**
 * GET /api/decisions?agentId=<id>&limit=<n>
 * Returns decision events for a single agent, or recent events across all agents.
 * All getLogs calls use getLogsWithRetry with bounded block range.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { fetchAgentDecisionEvents, fetchRecentDecisionEvents } from "@/lib/decisions";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const agentIdParam = searchParams.get("agentId");
  const limitParam = searchParams.get("limit");
  const limit = limitParam ? parseInt(limitParam, 10) : 50;

  try {
    let events;
    if (agentIdParam) {
      const agentId = BigInt(agentIdParam);
      events = await fetchAgentDecisionEvents(agentId);
    } else {
      events = await fetchRecentDecisionEvents(limit);
    }

    const serialised = events.map((e) => ({
      decisionId: e.decisionId.toString(),
      agentId: e.agentId.toString(),
      type: e.type,
      blockNumber: e.blockNumber.toString(),
      txHash: e.txHash,
      commitHash: e.commitHash,
      mandateId: e.mandateId,
      decisionHash: e.decisionHash,
      txRef: e.txRef,
      score: e.score?.toString(),
      decimals: e.decimals,
      outcomeRef: e.outcomeRef,
    }));

    return NextResponse.json({ ok: true, data: serialised });
  } catch (err) {
    console.error("[api/decisions]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500 }
    );
  }
}
