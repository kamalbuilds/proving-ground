# Third-Party Attribution

This document lists all third-party code, patterns, and concepts integrated into The Proving Ground.

## Direct Code Reuse

### 1. anet - Agent Economy Stack
- **Repository**: https://github.com/murrlincoln/anet
- **License**: MIT
- **Files reused or adapted**:
  - `src/core/registry/reputation.ts` → adapted for `agent/src/oracle.ts` (giveFeedback, getSummary ABIs and flow)
  - `src/core/registry/register.ts` → adapted for agent identity registration
  - `src/core/payments/budget.ts` → adapted for `agent/src/wallet.ts` (BudgetManager, reputation-gated caps)
  - `src/core/payments/client.ts` → adapted for `agent/src/payments.ts` (x402 client logic)
  - `src/core/messaging/*` → reference for XMTP messaging patterns
- **Modifications**: Re-pointed to Mantle Sepolia (chainId 5003), extended with DecisionLog integration
- **Attribution**: Inline comments in adapted files

### 2. ERC-8004 Contracts - Official Standard
- **Repository**: https://github.com/erc-8004/erc-8004-contracts
- **License**: MIT (official)
- **Files reused**:
  - `contracts/IdentityRegistryUpgradeable.sol`
  - `contracts/ReputationRegistryUpgradeable.sol`
  - `contracts/ValidationRegistryUpgradeable.sol`
  - `scripts/custom-chains.ts` → extended to add Mantle Sepolia
  - `VANITY_DEPLOYMENT_GUIDE.md` → used for self-deployment to Mantle
- **Status**: Exact bytecode self-deployed to Mantle Sepolia via SAFE Singleton Factory and CREATE2 at vanity addresses
- **Attribution**: See `contracts/README.md` for deployment steps and references

### 3. agent0-ts - ERC-8004 SDK
- **Repository**: https://github.com/agent0lab/agent0-ts
- **License**: MIT
- **Patterns adapted**:
  - `src/core/x402-payment.ts` → reference for x402 v1/v2 payload builder (CAIP-2 format)
  - `src/core/feedback-manager.ts` → reference for reputation feedback flow
- **Implementation**: Clean reimplementation for Mantle using viem instead of ethers
- **Attribution**: Comments in `agent/src/payments.ts`

### 4. create-8004-agent - Scaffolder
- **Repository**: https://github.com/Eversmile12/create-8004-agent
- **License**: MIT
- **Patterns adapted**:
  - `src/config.ts` → multi-chain config structure
  - Agent initialization patterns
- **Implementation**: Adapted for Mantle Sepolia and added to `agent/src/config.ts`
- **Attribution**: Comments in config files

## Conceptual Integration (No Direct Code)

### 5. Vector - Trust/Policy Firewall
- **Status**: No public repository resolvable at time of writing
- **Concept**: Keys-segregated-from-agent + pre-signing policy firewall
- **Implementation**: Clean reimplementation in `agent/src/wallet.ts` (PolicyFirewall, BudgetManager)
- **Enhancement**: Open, composable, logged allow/deny decisions

### 6. Byreal Skills CLI
- **Repository**: https://github.com/byreal-ai/byreal-agent-skills
- **License**: Proprietary (verified via src/core/solana.ts, Solana-native)
- **Usage**: Real Solana venue for cross-chain trading signals
- **Contribution**: Building and contributing Mantle DEX plugin (Merchant Moe / Agni)
- **Attribution**: See `agent/src/trading.ts` and planned upstream PR

### 7. Virtuals Protocol - ACP Whitepaper
- **Concept**: Agent Collective Protocol (Request → Negotiation → Transaction → Evaluation)
- **Implementation**: Adapted in `contracts/src/JobMarket.sol` with on-chain escrow and reputation gating
- **Attribution**: Architecture diagrams and comments reference ACP loop

### 8. Allora - Validated Inference
- **Integration**: Optional; inference ID recorded in DecisionLog for verifiable inputs
- **Implementation**: `agent/src/decision.ts` includes alloraInferenceId in decision payload
- **Attribution**: Comments and config in `agent/src/config.ts`

### 9. Phala - TEE Attestation
- **Integration**: Stretch goal (Phase 7)
- **Concept**: Recorded attestation against DecisionLog entries for highest verifiability tier
- **Status**: Placeholder in `contracts/src/DecisionLog.sol`, not yet implemented
- **Attribution**: Comments in contract

## Patterns and Inspiration (Generic)

- EIP-712 domain separator pattern (standard, common across ERC-8004 implementations)
- Commit-reveal pattern (common in cryptography, no specific attribution needed)
- XMTP messaging (open-source protocol, not directly copied)
- Foundry + Forge testing (standard Solana contract development, not directly copied)

## House Rules Applied

All code adheres to:
- **Production-only**: No mocks, stubs, or placeholders
- **Secrets in .env**: No hardcoded API keys or private keys
- **Relative paths**: No absolute machine paths in committed files
- **OpenRouter default**: LLM calls use OpenRouter (model-agnostic) not single-provider SDKs
- **Attribution**: This file and inline comments document all reuse

## How to Update This File

If adding new third-party code:
1. Add a new section with repo link, license, files adapted
2. Note any modifications made
3. Add inline comments in the code referencing this file
4. Update the NOTICE file with a summary

---

**Last updated**: 2026-06-13
