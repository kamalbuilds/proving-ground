/**
 * GET /api/jobs?limit=<n>
 * Returns all jobs from the AgentJobMarket with their current on-chain state.
 */
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { fetchJobs } from "@/lib/jobs";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const limitParam = searchParams.get("limit");
  const limit = limitParam ? parseInt(limitParam, 10) : 100;

  try {
    const jobs = await fetchJobs(limit);
    const serialised = jobs.map((j) => ({
      jobId: j.jobId.toString(),
      posterId: j.posterId.toString(),
      workerId: j.workerId.toString(),
      specURI: j.specURI,
      budget: j.budget.toString(),
      minScore: j.minScore.toString(),
      termsHash: j.termsHash,
      escrowed: j.escrowed.toString(),
      deliveryBlock: j.deliveryBlock.toString(),
      status: j.status,
    }));
    return NextResponse.json({ ok: true, data: serialised });
  } catch (err) {
    console.error("[api/jobs]", err);
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "unknown error" },
      { status: 500 }
    );
  }
}
