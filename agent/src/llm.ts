/**
 * OpenRouter LLM integration (model-agnostic per project rules).
 * Uses the standard openai-compatible REST API at https://openrouter.ai/api/v1.
 *
 * Fails loudly on missing OPENROUTER_API_KEY — never silently falls through.
 */

import { OPENROUTER_API_KEY, OPENROUTER_BASE_URL, DEFAULT_MODEL } from "./config.js";

export interface ChatMessage {
  role: "system" | "user" | "assistant";
  content: string;
}

export interface LLMResponse {
  content: string;
  model: string;
  usage: {
    promptTokens: number;
    completionTokens: number;
  };
}

/**
 * Call the OpenRouter chat completions endpoint.
 * Throws on HTTP error — never returns fake data on failure.
 */
export async function chat(
  messages: ChatMessage[],
  model: string = DEFAULT_MODEL,
  maxTokens = 512
): Promise<LLMResponse> {
  const res = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${OPENROUTER_API_KEY}`,
      "Content-Type": "application/json",
      "HTTP-Referer": "https://github.com/proving-ground/agent",
      "X-Title": "The Proving Ground Agent",
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: maxTokens,
    }),
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(`[OpenRouter] HTTP ${res.status}: ${body}`);
  }

  const data = (await res.json()) as {
    choices: Array<{ message: { content: string } }>;
    model: string;
    usage: { prompt_tokens: number; completion_tokens: number };
  };

  const content = data.choices?.[0]?.message?.content;
  if (!content) {
    throw new Error("[OpenRouter] Empty content in response");
  }

  return {
    content,
    model: data.model,
    usage: {
      promptTokens: data.usage?.prompt_tokens ?? 0,
      completionTokens: data.usage?.completion_tokens ?? 0,
    },
  };
}

/**
 * Ask the LLM to form a trading signal decision and return it as JSON.
 * The response schema is validated — throws if the LLM returns malformed data.
 */
export async function formTradingDecision(context: {
  agentName: string;
  task: string;
  alloraSignal?: string;
}): Promise<{
  actionType: string;
  reasoning: string;
  confidence: number; // 0–1
  params: Record<string, string>;
}> {
  const { agentName, task, alloraSignal } = context;

  const systemPrompt = `You are ${agentName}, an autonomous AI trading agent operating on Mantle blockchain.
You make decisions that are cryptographically signed and permanently recorded on-chain.
Every decision you make becomes a benchmark record. Be precise and honest.
Always respond with valid JSON only, no markdown fences.`;

  const userPrompt = `Task: ${task}
${alloraSignal ? `Allora inference signal: ${alloraSignal}` : ""}

Decide what action to take. Respond with JSON matching this schema exactly:
{
  "actionType": "swap|hire|pay|research|hold",
  "reasoning": "<1-2 sentence explanation>",
  "confidence": <0.0 to 1.0>,
  "params": {
    "tokenIn": "<symbol or address>",
    "tokenOut": "<symbol or address>",
    "amount": "<amount in wei as string>",
    "notes": "<any extra context>"
  }
}`;

  const response = await chat(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    DEFAULT_MODEL,
    256
  );

  let parsed: {
    actionType: string;
    reasoning: string;
    confidence: number;
    params: Record<string, string>;
  };

  try {
    parsed = JSON.parse(response.content);
  } catch {
    throw new Error(`[LLM] Failed to parse decision JSON: ${response.content}`);
  }

  if (!parsed.actionType || !parsed.reasoning || typeof parsed.confidence !== "number") {
    throw new Error(`[LLM] Decision schema validation failed: ${JSON.stringify(parsed)}`);
  }

  return parsed;
}

/**
 * Scout agent: produce a research signal about a token or market.
 */
export async function formResearchSignal(params: {
  agentName: string;
  topic: string;
  alloraData?: string;
}): Promise<{ signal: string; confidence: number; recommendation: string }> {
  const { agentName, topic, alloraData } = params;

  const response = await chat(
    [
      {
        role: "system",
        content: `You are ${agentName}, a research and signal agent. Analyse market conditions and produce actionable signals. Respond in valid JSON only.`,
      },
      {
        role: "user",
        content: `Research topic: ${topic}
${alloraData ? `External data: ${alloraData}` : ""}

Respond with:
{"signal": "<BUY|SELL|HOLD>", "confidence": <0.0-1.0>, "recommendation": "<1 sentence>"}`,
      },
    ],
    DEFAULT_MODEL,
    128
  );

  let parsed: { signal: string; confidence: number; recommendation: string };
  try {
    parsed = JSON.parse(response.content);
  } catch {
    throw new Error(`[LLM] Failed to parse signal JSON: ${response.content}`);
  }

  return parsed;
}
