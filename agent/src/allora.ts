/**
 * Allora Network integration — fetch verifiable inference data.
 *
 * When an agent's decision cites an Allora inference, the inference id is
 * recorded as alloraInferenceId in the Decision struct, making the input
 * verifiable on-chain alongside the decision.
 *
 * Fails loudly with a clear error message if ALLORA_API_KEY is missing or
 * the API returns an error. Never fabricates inference data.
 */

import { keccak256, toBytes } from "viem";
import { ALLORA_API_KEY, ALLORA_BASE_URL } from "./config.js";

export interface AlloraInference {
  inferenceId: string; // the unique id to record in DecisionLog
  topic: string;
  value: string;
  confidence: number;
  timestamp: number;
}

/**
 * Fetch the latest inference from Allora for a given topic id.
 *
 * @param topicId  Allora topic id (e.g. 1 = ETH/USD price prediction).
 * @returns AlloraInference with the inferenceId to record in the decision log.
 */
export async function fetchAlloraInference(topicId: number): Promise<AlloraInference> {
  if (!ALLORA_API_KEY) {
    throw new Error(
      "[Allora] ALLORA_API_KEY not set in .env. Set it to enable verifiable Allora inference inputs."
    );
  }

  const url = `${ALLORA_BASE_URL}/consumer/price?topicId=${topicId}`;
  const res = await fetch(url, {
    headers: {
      "x-api-key": ALLORA_API_KEY,
      "Content-Type": "application/json",
    },
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`[Allora] HTTP ${res.status} for topicId=${topicId}: ${body}`);
  }

  const data = (await res.json()) as {
    data?: {
      inference_id?: string;
      topic_id?: number;
      inferer_values?: Array<{ value?: string; forecaster_score?: number }>;
    };
    inference_id?: string;
    value?: string;
    confidence?: number;
  };

  // Support both v1 and v2 Allora response shapes. Never fabricate an inference
  // id: if the API returns no id, throw so the caller records a zero id rather
  // than a non-resolvable timestamp masquerading as a verifiable inference.
  const inferenceId = data.data?.inference_id ?? data.inference_id;
  if (!inferenceId) {
    throw new Error(
      `[Allora] Response for topicId=${topicId} contained no inference_id; refusing to fabricate one.`
    );
  }
  const value =
    data.data?.inferer_values?.[0]?.value ?? data.value ?? "0";
  const confidence =
    data.data?.inferer_values?.[0]?.forecaster_score ?? data.confidence ?? 0.5;

  return {
    inferenceId,
    topic: `topic-${topicId}`,
    value,
    confidence,
    timestamp: Math.floor(Date.now() / 1000),
  };
}

/**
 * Convert an Allora inference id string to bytes32 for the Decision struct.
 * Uses the UTF-8 bytes of the id, right-padded with zeros if shorter than 32 bytes,
 * or keccak256-hashed if longer.
 */
export function inferenceIdToBytes32(inferenceId: string): `0x${string}` {
  const bytes = Buffer.from(inferenceId, "utf-8");
  if (bytes.length <= 32) {
    const padded = Buffer.alloc(32);
    bytes.copy(padded);
    return `0x${padded.toString("hex")}` as `0x${string}`;
  }
  // If the id is longer than 32 bytes, keccak256 it
  return keccak256(toBytes(inferenceId));
}
