/**
 * Job market data fetching.
 *
 * Reads JobPosted events from AgentJobMarket, bounded from DEPLOY_BLOCK.
 * Uses getLogsWithRetry with bounded block range.
 */

import { parseAbiItem } from "viem";
import { publicClient } from "./viemClient";
import { getLogsWithRetry } from "./rpcRetry";
import { AGENT_JOB_MARKET_ADDRESS, DEPLOY_BLOCK, MAX_LOG_PAGES } from "./contracts";
import { AGENT_JOB_MARKET_ABI } from "./abis";

export type JobStatus =
  | "Open"
  | "Negotiating"
  | "Active"
  | "Delivered"
  | "Complete"
  | "Disputed"
  | "Refunded";

export const JOB_STATUS_MAP: Record<number, JobStatus> = {
  0: "Open",
  1: "Negotiating",
  2: "Active",
  3: "Delivered",
  4: "Complete",
  5: "Disputed",
  6: "Refunded",
};

export interface JobDetail {
  jobId: bigint;
  posterId: bigint;
  workerId: bigint;
  specURI: string;
  budget: bigint;
  minScore: bigint;
  termsHash: `0x${string}`;
  escrowed: bigint;
  deliveryBlock: bigint;
  status: JobStatus;
}

const JOB_POSTED_EVENT = parseAbiItem(
  "event JobPosted(uint256 indexed jobId, uint256 indexed posterId, uint256 budget, uint256 minScore, string specURI)"
);

/**
 * Compute a safe getLogs lower-bound.
 * When DEPLOY_BLOCK is set (> 0), use it.  When unset, fall back to
 * (latestBlock - 10_000) to avoid a full-chain scan in the browser.
 */
async function safeFrom(): Promise<bigint> {
  if (DEPLOY_BLOCK > 0n) return DEPLOY_BLOCK;
  const latest = await publicClient.getBlockNumber();
  return latest > 10_000n ? latest - 10_000n : 1n;
}

/** Fetch all job IDs from JobPosted events and return their current on-chain state. */
export async function fetchJobs(limit = 100): Promise<JobDetail[]> {
  const logs = await getLogsWithRetry(
    publicClient,
    AGENT_JOB_MARKET_ADDRESS,
    JOB_POSTED_EVENT,
    await safeFrom(),
    "latest",
    1_000n,
    MAX_LOG_PAGES
  );

  const jobIds = logs
    .map((log) => {
      const jobId = log.args["jobId"];
      return typeof jobId === "bigint" ? jobId : undefined;
    })
    .filter((id): id is bigint => id !== undefined)
    .slice(-limit); // most recent N jobs

  const jobs = await Promise.all(
    jobIds.map(async (jobId): Promise<JobDetail | null> => {
      try {
        const job = await publicClient.readContract({
          address: AGENT_JOB_MARKET_ADDRESS,
          abi: AGENT_JOB_MARKET_ABI,
          functionName: "getJob",
          args: [jobId],
        });

        return {
          jobId,
          posterId: job.posterId,
          workerId: job.workerId,
          specURI: job.specURI,
          budget: job.budget,
          minScore: job.minScore,
          termsHash: job.termsHash,
          escrowed: job.escrowed,
          deliveryBlock: job.deliveryBlock,
          status: JOB_STATUS_MAP[job.status] ?? "Open",
        };
      } catch (err) {
        console.error(`[jobs] failed to load job ${jobId}:`, err);
        return null;
      }
    })
  );

  return jobs
    .filter((j): j is JobDetail => j !== null)
    .sort((a, b) => (b.jobId > a.jobId ? 1 : -1));
}
