# The Proving Ground — Agent Runtime

TypeScript agent runtime for the Proving Ground protocol. Implements the full decision lifecycle, ACP job market loop, reputation oracle SDK, XMTP negotiation, x402 micropayments, and a Byreal-compatible Mantle DEX plugin.

## Prerequisites

- Node.js 18+ (20 recommended)
- Deployed contracts (see `../contracts/README.md`)
- `.env` file populated from `.env.example`

## Setup

```bash
# Install dependencies
npm install

# Copy and fill environment vars
cp .env.example .env
# Edit .env: set AGENT_PRIVATE_KEY, OPENROUTER_API_KEY, and contract addresses
```

## Running

```bash
# Full demo run (registers agents, runs Scout decision cycle, runs ACP loop if AGENT_B_PRIVATE_KEY set)
npm start

# TypeScript compile check (no emit)
npx tsc --noEmit

# Build to dist/
npm run build
```

## Environment variables

See `.env.example` for all variables. The minimum required set:

| Variable | Description |
|---|---|
| `AGENT_PRIVATE_KEY` | Scout agent wallet key (0x-prefixed) |
| `OPENROUTER_API_KEY` | OpenRouter key for model-agnostic LLM calls |
| `DECISION_LOG` | Deployed DecisionLog contract address |
| `JOB_MARKET` | Deployed AgentJobMarket contract address |
| `REPUTATION_ORACLE` | Deployed ReputationOracle contract address |

Optional for the full ACP demo:

| Variable | Description |
|---|---|
| `AGENT_B_PRIVATE_KEY` | Trader agent wallet key |
| `ALLORA_API_KEY` | Allora Network API key for verifiable inference |
| `MERCHANT_MOE_ROUTER` | Merchant Moe router address (Mantle Sepolia DEX) |

## Module map

```
src/
  config.ts              — chain definition, env loading, fail-loudly assertions
  abis.ts                — typed `as const` ABIs for all four contracts + registries
  client.ts              — viem public + wallet clients, retry helpers, bounded getLogs
  decision.ts            — commit/reveal/sign/score decision lifecycle + EIP-712 helpers
  reputation.ts          — getAgentScore(), getAgentScoreDetail(), giveFeedback()
  identity.ts            — ERC-8004 register(), setAgentWallet(), ownerOf()
  jobmarket.ts           — postJob, commitBid, fundEscrow, deliver, evaluate (ACP loop)
  llm.ts                 — OpenRouter chat, formTradingDecision, formResearchSignal
  allora.ts              — Allora inference fetch + inferenceId → bytes32 converter
  messaging.ts           — XMTP client init, send/listen, buildTermsDocument
  x402.ts                — x402 HTTP 402 → EIP-3009 TransferWithAuthorization client
  byreal-mantle-plugin.ts — Byreal-compatible Mantle DEX plugin (swap/quote/balance)
  indexer.ts             — scan all ERC-8004 agents on Mantle, rank by oracle score
  agents/
    scout.ts             — Scout agent: research, Allora input, commit-reveal signal
    trader.ts            — Trader agent: ACP job post, escrow, execute, evaluate
  agent.ts               — main entrypoint: orchestrates the full demo flow
```

## Decision lifecycle (the benchmark)

Every agent action passes through this lifecycle:

1. **Decide** — LLM forms intent (OpenRouter, model-agnostic)
2. **Commit** — `DecisionLog.commit(agentId, keccak256(decision, salt), mandateId)` anchors the hash on-chain before execution (prevents hindsight edits)
3. **Sign** — agent EIP-712-signs the decision payload with its `agentWallet`
4. **Execute** — policy firewall check, then action executes (trade, x402 pay, job step)
5. **Reveal** — `DecisionLog.reveal(decisionId, decision, salt, sig, txRef, agentWallet)` anchors the full signed record
6. **Score** — resolver calls `DecisionLog.score()`, updating the reputation oracle

## Byreal Mantle plugin

`src/byreal-mantle-plugin.ts` implements the same `catalog`/`skill`/`swap` surface as the official `byreal-agent-skills` CLI against Merchant Moe / Agni on Mantle Sepolia. Set `MERCHANT_MOE_ROUTER` to enable swap execution.

## ACP loop

With `AGENT_B_PRIVATE_KEY` set, the runtime runs the full Virtuals ACP loop:

```
Scout (Agent A)                    Trader (Agent B)
     |                                    |
     |                       postJob()    |
     |<--- XMTP negotiation ------------->|
     | commitBid() (reputation-gated)     |
     |                          fund()    |
     |  researchAndCommit()               |
     |  (Allora + LLM + commit-reveal)    |
     |                                    |
     | deliver()                          |
     |                    evaluate()      |
     |                    (escrow→Scout)  |
     |  revealResearch()                  |
     | ← score in DecisionLog + Oracle →  |
```

## XMTP

Set `XMTP_ENV=dev` (default) or `XMTP_ENV=production`. The `messaging.ts` module wraps XMTP v13 JS SDK. Both agents must have XMTP clients initialised for message exchange to work.

## Attribution

See `../THIRD_PARTY.md` for full attribution.  
Key reuse: ERC-8004 ABIs and patterns from `erc-8004/erc-8004-contracts` (MIT) and `murrlincoln/anet` (MIT).
