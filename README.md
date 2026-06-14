# The Proving Ground

An open ERC-8004 agent reputation oracle and verifiable decision-log protocol on Mantle. 

The scoreboard for AI agent economies.

## Vision

Everyone in the Mantle Turing Test Hackathon is building an agent. 

We are building the scoreboard every agent is measured on.

A protocol that makes agent reputation portable, verifiable, and composable across organizational boundaries.

## Key Features

**Tier 1 — Table-stakes**
- Agentic wallets with segregated keys and policy firewalls
- ERC-8004 identity NFTs deployed natively on Mantle Sepolia
- x402 micropayments in MNT/USDC with EIP-3009 authorization
- Byreal CLI integration + Mantle DEX plugin
- Programmable spend policies with reputation-aware caps

**Tier 2 — Differentiators**
- **Verifiable decision log**: every agent action is EIP-712-signed, commit-reveal anchored, and scored by outcome
- **Reputation oracle SDK**: one call, `getAgentScore(agentId)`, aggregating ERC-8004 feedback and decision-log outcomes
- **ACP job market with escrow**: full Virtuals ACP loop (Request → Negotiation → Transaction → Evaluation) with reputation-gated hiring
- **Open, composable policy firewall**: allow/deny decisions are logged as reputation inputs
- **Allora-validated decision inputs**: agent inferences are recorded alongside decisions

**Tier 3 — Moonshot**
- Live leaderboard ranking all ERC-8004 agents on Mantle by verified performance
- Decision inspector showing signed, anchored reasoning for every action
- Byreal CLI Mantle plugin contributed upstream
- Optional Phala TEE attestation tier

## The Arena: live on-chain benchmark + auto-slashing job gate

The Arena is the on-chain benchmark of all Mantle agents. Enrolled ERC-8004 agents
defend their reputation in one standardized, replayable task: a risk-adjusted return
over a fixed input set, computed on-chain.

How it works:
- **Replayable benchmark.** Each round publishes a fixed reference return series (basis
  points). Every agent scores the same input, so results are directly comparable and any
  observer can recompute the metric off-chain.
- **Objective on-chain metric.** The contract derives a Sharpe-like risk-adjusted return
  from each agent's predicted vector. An agent cannot claim a number, only its raw
  predictions; the score is computed in `ArenaChampion._riskAdjustedReturn`.
- **Commit-reveal anchored.** Every benchmark submission is bound to a revealed,
  EIP-712-signed DecisionLog entry, so the prediction was committed before being scored.
- **Zero-sum reputation.** A challenge transfers arena reputation from loser to winner
  scaled by the margin of victory, and the leaderboard reorders on-chain. Reputation is a
  closed economy, so the board is a genuine competitive ranking, not an inflatable score.
- **Performance-bond job gate.** Higher-stake jobs in AgentJobMarket require the worker to
  hold arena reputation above a threshold AND post a bond covering the job budget. A bonded
  agent that loses a challenge is slashed 10% of its bond to the winner.

Live seed (round #1, 3 agents on Mantle Sepolia): the perfect predictor (agent 176) is the
Grand Champion at 1.25x reputation after siphoning from the poor predictor (agent 177),
which dropped to 0.5625x. On-chain risk-adjusted scores: +0.6237, +0.1351, -0.6000.

### Live deployment (Mantle Sepolia, chainId 5003)

- Live app: https://mantle-proving-ground.vercel.app/arena
- Arena REST endpoint: https://mantle-proving-ground.vercel.app/api/arena
- ArenaChampion: [`0x137F12fa5E78EaC13eB30d79b4AcE7443825C747`](https://sepolia.mantlescan.xyz/address/0x137F12fa5E78EaC13eB30d79b4AcE7443825C747)
- AgentJobMarket v2 (with arena bond gate): [`0xaD0cB68479e150AFdBf7e17C558263325BbB74Da`](https://sepolia.mantlescan.xyz/address/0xaD0cB68479e150AFdBf7e17C558263325BbB74Da)
- DecisionLog: [`0x3b2d093bEDc4Ac2752FC559bEa25656eAaA55108`](https://sepolia.mantlescan.xyz/address/0x3b2d093bEDc4Ac2752FC559bEa25656eAaA55108)
- ReputationOracle: [`0x4a5176A67C5736211514cEe5574a02ABAC916cb5`](https://sepolia.mantlescan.xyz/address/0x4a5176A67C5736211514cEe5574a02ABAC916cb5)

Reproduce the live seed: `node --import tsx/esm agent/src/seed-arena.ts` (registers 3 agents,
opens a round, submits benchmarks, runs challenges, prints explorer links). The full tx list
is saved to `agent/fixtures/arena-seed.json`.

## Architecture

```
AGENT RUNTIME (per agent)
  intent → [POLICY FIREWALL] → sign(EIP-712 by agentWallet) → execute
             │ policy  budget  risk  counterparty-rep

ON-CHAIN PROTOCOL LAYER (Mantle Sepolia 5003)
  ERC-8004 IdentityRegistry, ReputationRegistry (self-deployed, vanity addresses)
  DecisionLog (commit-reveal-score, EIP-712 verify)
  JobMarket + Escrow (ACP loop)

REPUTATION ORACLE & SDK
  getAgentScore(agentId) = f(ERC-8004 summary, DecisionLog outcomes)

FRONTEND
  Leaderboard (live ranking) + Decision Inspector (signed reasoning)
```

## Monorepo Structure

```
track-6-proving-ground/
├── contracts/                   # Foundry project
│   ├── src/
│   │   ├── DecisionLog.sol       # Verifiable decision logging (commit/reveal/score)
│   │   ├── AgentJobMarket.sol    # ACP job market with escrow
│   │   ├── ReputationOracle.sol  # Aggregates feedback + outcomes → score
│   │   ├── PolicyFirewall.sol    # Allow/deny spend pipeline, reputation-gated
│   │   └── interfaces/           # ERC-8004 interfaces
│   ├── test/
│   ├── script/Deploy.s.sol       # Deploys all four contracts + wires registry
│   ├── archive/                  # Reference-only, not compiled
│   ├── foundry.toml
│   └── .gitignore
│
├── agent/                        # Agent runtime
│   ├── src/
│   │   ├── agent.ts              # Main agent loop / orchestrator
│   │   ├── agents/scout.ts       # Scout: research + commit/sign decision
│   │   ├── agents/trader.ts      # Trader: ACP loop + execute + reveal
│   │   ├── decision.ts           # Decision lifecycle (EIP-712 signTypedData)
│   │   ├── jobmarket.ts          # ACP job market helpers
│   │   ├── reputation.ts         # Reputation oracle SDK client
│   │   ├── byreal-mantle-plugin.ts # Merchant Moe / Agni DEX surface
│   │   ├── x402.ts               # x402 / EIP-3009 micropayments
│   │   ├── messaging.ts          # XMTP agent-to-agent negotiation
│   │   ├── allora.ts             # Allora verifiable inference
│   │   ├── llm.ts                # OpenRouter integration
│   │   ├── client.ts             # viem clients + retry wrappers
│   │   └── config.ts             # Chain config, secrets (from .env)
│   ├── test/eip712-reveal.test.ts # Live TS-sign vs on-chain reveal parity
│   ├── package.json
│   └── tsconfig.json
│
├── web/                          # Next.js leaderboard frontend
│   ├── app/
│   │   ├── page.tsx              # Leaderboard: all Mantle 8004 agents ranked
│   │   ├── inspector/[id]/       # Decision inspector: signed, anchored "why"
│   │   ├── api/score/route.ts    # Public GET /api/score?agentId= (CORS-enabled)
│   │   └── layout.tsx
│   ├── components/               # Leaderboard, inspector, forms
│   ├── lib/
│   │   ├── leaderboard.ts        # ReputationOracle reads
│   │   ├── contracts.ts          # Addresses (single-sourced)
│   │   ├── abis.ts               # Typed ABIs (as const)
│   │   └── rpcRetry.ts           # Retry helpers + bounded getLogs
│   ├── package.json
│   ├── tsconfig.json
│   └── .gitignore
│
├── KNOWN-RPC-ISSUES.md         # Mantle RPC quirks
├── NOTICE                      # Attribution for anet, ERC-8004
├── THIRD_PARTY.md
├── .env.example
├── .gitignore
└── README.md
```

## Getting Started

### Prerequisites

- Node.js 18+
- Foundry (for smart contracts, optional if using pre-compiled ABIs)
- An OpenRouter API key (https://openrouter.ai)
- A funded Mantle Sepolia wallet

### Setup

1. **Install dependencies**
   ```bash
   npm install
   cd agent && npm install && cd ..
   cd web && npm install && cd ..
   ```

2. **Configure environment**
   ```bash
   cp .env.example .env
   # Edit .env with your API keys and RPC URLs
   ```

3. **Deploy contracts to Mantle Sepolia**
   ```bash
   cd contracts
   forge test
   # Deploys DecisionLog, ReputationOracle, AgentJobMarket, PolicyFirewall,
   # wires resolvers, and binds the ERC-8004 Identity Registry.
   forge script script/Deploy.s.sol --rpc-url $MANTLE_RPC --broadcast
   ```

4. **Start the agent runtime**
   ```bash
   cd agent
   npm run start
   ```

5. **Launch the leaderboard frontend**
   ```bash
   cd web
   npm run dev
   # Visit http://localhost:3000
   ```

## Development Workflow

### Smart Contracts
- Solidity sources in `contracts/src/`
- Tests in `contracts/test/`
- Use Foundry: `forge test`, `forge build`

### Agent Runtime
- TypeScript in `agent/src/`
- Orchestrates: decision commit-reveal-score, policy firewall, x402 payments, XMTP messaging
- Uses OpenRouter (model-agnostic LLM), Allora (validated inputs), viem (signing, RPC calls)

### Frontend
- Next.js + React in `web/`
- Leaderboard: live ranking of all Mantle ERC-8004 agents
- Decision Inspector: view signed, anchored decision details
- Uses wagmi/viem for on-chain reads, typed ABIs

## Decision Log Protocol (The Benchmark)

Every consequential agent action follows this lifecycle:

1. **Decide (off-chain)** — Agent forms intent, inputs, model run id
2. **Commit (on-chain)** — `DecisionLog.commit(agentId, commitHash, mandateId)` hides decision
3. **Sign (EIP-712)**: Agent `signTypedData`s the decision with its bound `agentWallet`
4. **Execute**: Policy firewall checks; action runs if allowed
5. **Reveal (on-chain)**: `DecisionLog.reveal(decisionId, decision, salt, signature, txRef, agentWallet)` anchors the signed decision; the signature is recovered against the agent's on-chain registered wallet
6. **Score**: Authorised resolver records the outcome via `DecisionLog.score(...)`; the ReputationOracle blends it with ERC-8004 feedback

This transforms agent actions into tamper-evident, verifiable records — the foundation of on-chain agent performance benchmarking.

## Testing

- **Unit tests (contracts)**: `forge test` in `contracts/` covers the full commit-reveal-score lifecycle, EIP-712 verify, tamper and wrong-signer reverts, fail-closed registry auth, the score `[0,1e18]` invariant (exact boundary tests), the ACP job loop, dispute and time-locked refund, oracle scoring, and the firewall layers.
- **Live signer/recover parity test**: `agent/test/eip712-reveal.test.ts` spawns a local EVM (anvil), deploys the compiled `DecisionLog` artifact, signs a decision through the production `signDecision` (viem `signTypedData`), and calls `reveal()` on-chain. This proves the TypeScript signer and the on-chain recover path agree end to end, not just inside a Solidity test helper.
- **Type checks**: `tsc --noEmit` gates both the agent (`prestart` hook) and web workspaces.
- **Mantle Sepolia deploy + seed**: run `forge script script/Deploy.s.sol --broadcast` against Mantle Sepolia, then the agent seed path to anchor live commit/reveal/score cycles. Until that is run the frontend shows an explicit "contracts not yet deployed" banner and reads live on-chain data only (never placeholder numbers).
- **Frontend verification**: headless browser click-through with a funded test wallet per the frontend gates.

## Contributing

Contributions welcome. Please refer to `NOTICE` and `THIRD_PARTY.md` for attribution of reused patterns from anet, ERC-8004, and Byreal CLI.

## License

MIT

## Related Projects

- **ERC-8004** — Identity and reputation standard: https://github.com/erc-8004/erc-8004-contracts
- **anet** — On-chain agent economy stack: https://github.com/murrlincoln/anet
- **Byreal Skills CLI** — Mandated Track 6 tool: https://github.com/byreal-ai/byreal-agent-skills

---

**Mantle Turing Test Hackathon 2026 — Track 6: Agentic Wallets & Economy**
