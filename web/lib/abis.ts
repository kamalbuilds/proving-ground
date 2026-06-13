/**
 * Typed ABIs for all four Proving Ground contracts plus ERC-8004 registry interfaces.
 * Imported `as const` so TypeScript narrows function names at compile time.
 * Never use `as Abi` loose cast on functionName – that disables type-level validation.
 *
 * ABI sources:
 *   contracts/out/DecisionLog.sol/DecisionLog.json
 *   contracts/out/ReputationOracle.sol/ReputationOracle.json
 *   contracts/out/AgentJobMarket.sol/AgentJobMarket.json
 *   contracts/out/PolicyFirewall.sol/PolicyFirewall.json
 *   contracts/out/IERC8004Identity.sol/IERC8004Identity.json
 *   contracts/out/IERC8004Reputation.sol/IERC8004Reputation.json
 */

export const DECISION_LOG_ABI = [
  {
    type: "function",
    name: "commit",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "commitHash", type: "bytes32" },
      { name: "mandateId", type: "bytes32" },
    ],
    outputs: [{ name: "decisionId", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "reveal",
    inputs: [
      { name: "decisionId", type: "uint256" },
      {
        name: "decision",
        type: "tuple",
        components: [
          { name: "agentId", type: "uint256" },
          { name: "mandateId", type: "bytes32" },
          { name: "actionType", type: "string" },
          { name: "payload", type: "bytes" },
          { name: "alloraInferenceId", type: "bytes32" },
          { name: "modelRunId", type: "string" },
        ],
      },
      { name: "salt", type: "bytes32" },
      { name: "agentSig", type: "bytes" },
      { name: "txRef", type: "bytes32" },
      { name: "agentWallet", type: "address" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "score",
    inputs: [
      { name: "decisionId", type: "uint256" },
      { name: "value", type: "int128" },
      { name: "decimals", type: "uint8" },
      { name: "outcomeRef", type: "bytes32" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getAgentDecisions",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "uint256[]" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getDecision",
    inputs: [{ name: "decisionId", type: "uint256" }],
    outputs: [
      {
        name: "meta",
        type: "tuple",
        components: [
          { name: "agentId", type: "uint256" },
          { name: "mandateId", type: "bytes32" },
          { name: "commitBlock", type: "uint256" },
          { name: "revealBlock", type: "uint256" },
          { name: "revealHash", type: "bytes32" },
          { name: "txRef", type: "bytes32" },
          { name: "scored", type: "bool" },
        ],
      },
      { name: "s", type: "int128" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getScoredCount",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "count", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "decisionCounter",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "decisions",
    inputs: [{ name: "", type: "uint256" }],
    outputs: [
      { name: "agentId", type: "uint256" },
      { name: "mandateId", type: "bytes32" },
      { name: "commitBlock", type: "uint256" },
      { name: "revealBlock", type: "uint256" },
      { name: "revealHash", type: "bytes32" },
      { name: "txRef", type: "bytes32" },
      { name: "scored", type: "bool" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "domainSeparator",
    inputs: [],
    outputs: [{ name: "", type: "bytes32" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "setResolver",
    inputs: [
      { name: "resolver", type: "address" },
      { name: "allowed", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "event",
    name: "DecisionCommitted",
    inputs: [
      { name: "decisionId", type: "uint256", indexed: true },
      { name: "agentId", type: "uint256", indexed: true },
      { name: "commitHash", type: "bytes32", indexed: false },
      { name: "mandateId", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "DecisionRevealed",
    inputs: [
      { name: "decisionId", type: "uint256", indexed: true },
      { name: "agentId", type: "uint256", indexed: true },
      { name: "decisionHash", type: "bytes32", indexed: false },
      { name: "txRef", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "DecisionScored",
    inputs: [
      { name: "decisionId", type: "uint256", indexed: true },
      { name: "agentId", type: "uint256", indexed: true },
      { name: "score", type: "int128", indexed: false },
      { name: "decimals", type: "uint8", indexed: false },
      { name: "outcomeRef", type: "bytes32", indexed: false },
    ],
  },
] as const;

export const REPUTATION_ORACLE_ABI = [
  {
    type: "function",
    name: "getAgentScore",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "score", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getAgentScoreDetail",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [
      { name: "rawFeedbackCount", type: "uint256" },
      { name: "rawFeedbackValue", type: "int256" },
      { name: "scoredDecisions", type: "uint256" },
      { name: "meanDecisionScore", type: "int256" },
      { name: "compositeScore", type: "uint256" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "schemaId",
    inputs: [],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
] as const;

export const AGENT_JOB_MARKET_ABI = [
  {
    type: "function",
    name: "postJob",
    inputs: [
      { name: "posterId", type: "uint256" },
      { name: "specURI", type: "string" },
      { name: "budget", type: "uint256" },
      { name: "minScore", type: "uint256" },
    ],
    outputs: [{ name: "jobId", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "commitBid",
    inputs: [
      { name: "jobId", type: "uint256" },
      { name: "bidderId", type: "uint256" },
      { name: "termsHash", type: "bytes32" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "fund",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
    stateMutability: "payable",
  },
  {
    type: "function",
    name: "deliver",
    inputs: [
      { name: "jobId", type: "uint256" },
      { name: "deliveryRef", type: "bytes32" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "evaluate",
    inputs: [
      { name: "jobId", type: "uint256" },
      { name: "decisionId", type: "uint256" },
      { name: "scoreValue", type: "int128" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "dispute",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "refund",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getJob",
    inputs: [{ name: "jobId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "posterId", type: "uint256" },
          { name: "workerId", type: "uint256" },
          { name: "specURI", type: "string" },
          { name: "budget", type: "uint256" },
          { name: "minScore", type: "uint256" },
          { name: "termsHash", type: "bytes32" },
          { name: "escrowed", type: "uint256" },
          { name: "fundedBlock", type: "uint256" },
          { name: "deliveryBlock", type: "uint256" },
          { name: "status", type: "uint8" },
        ],
      },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getPaymentLimit",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "minBudget", type: "uint256" },
      { name: "maxBudget", type: "uint256" },
    ],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "jobCounter",
    inputs: [],
    outputs: [{ name: "", type: "uint256" }],
    stateMutability: "view",
  },
  {
    type: "event",
    name: "JobPosted",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "posterId", type: "uint256", indexed: true },
      { name: "budget", type: "uint256", indexed: false },
      { name: "minScore", type: "uint256", indexed: false },
      { name: "specURI", type: "string", indexed: false },
    ],
  },
  {
    type: "event",
    name: "BidCommitted",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "bidderId", type: "uint256", indexed: true },
      { name: "termsHash", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "EscrowFunded",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "amount", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "WorkDelivered",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "workerId", type: "uint256", indexed: true },
      { name: "deliveryRef", type: "bytes32", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobCompleted",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "workerPayout", type: "uint256", indexed: false },
    ],
  },
  {
    type: "event",
    name: "JobDisputed",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "evaluator", type: "address", indexed: true },
    ],
  },
  {
    type: "event",
    name: "JobRefunded",
    inputs: [
      { name: "jobId", type: "uint256", indexed: true },
      { name: "posterRefund", type: "uint256", indexed: false },
    ],
  },
] as const;

export const POLICY_FIREWALL_ABI = [
  {
    type: "function",
    name: "setPolicy",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "maxTxValue", type: "uint256" },
      { name: "sessionBudget", type: "uint256" },
      { name: "sessionLength", type: "uint256" },
      { name: "minCounterpartyScore", type: "uint256" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setAllowlist",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "target", type: "address" },
      { name: "allowed", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setDenylist",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "target", type: "address" },
      { name: "denied", type: "bool" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "checkAction",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "target", type: "address" },
      { name: "value", type: "uint256" },
      { name: "counterpartyId", type: "uint256" },
      { name: "mandateId", type: "bytes32" },
      { name: "commitHash", type: "bytes32" },
    ],
    outputs: [
      { name: "allowed", type: "bool" },
      { name: "reason", type: "string" },
      { name: "decisionId", type: "uint256" },
    ],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "previewAction",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "target", type: "address" },
      { name: "value", type: "uint256" },
      { name: "counterpartyId", type: "uint256" },
    ],
    outputs: [
      { name: "", type: "bool" },
      { name: "", type: "string" },
    ],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getPolicy",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [
      {
        name: "",
        type: "tuple",
        components: [
          { name: "maxTxValue", type: "uint256" },
          { name: "sessionBudget", type: "uint256" },
          { name: "sessionSpent", type: "uint256" },
          { name: "sessionResetBlock", type: "uint256" },
          { name: "sessionLength", type: "uint256" },
          { name: "minCounterpartyScore", type: "uint256" },
          { name: "active", type: "bool" },
        ],
      },
    ],
    stateMutability: "view",
  },
] as const;

export const IDENTITY_REGISTRY_ABI = [
  {
    type: "function",
    name: "register",
    inputs: [{ name: "agentURI", type: "string" }],
    outputs: [{ name: "agentId", type: "uint256" }],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setAgentWallet",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "wallet", type: "address" },
      { name: "deadline", type: "uint256" },
      { name: "sig", type: "bytes" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "setMetadata",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "key", type: "string" },
      { name: "value", type: "string" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "ownerOf",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getAgentWallet",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "address" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "tokenURI",
    inputs: [{ name: "agentId", type: "uint256" }],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
  {
    type: "function",
    name: "getMetadata",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "key", type: "string" },
    ],
    outputs: [{ name: "", type: "string" }],
    stateMutability: "view",
  },
] as const;

export const REPUTATION_REGISTRY_ABI = [
  {
    type: "function",
    name: "giveFeedback",
    inputs: [
      { name: "schemaId", type: "string" },
      { name: "agentId", type: "uint256" },
      { name: "value", type: "int256" },
      { name: "valueDecimals", type: "uint8" },
      { name: "tag1", type: "bytes32" },
      { name: "tag2", type: "bytes32" },
      { name: "ref", type: "bytes32" },
      { name: "feedbackURI", type: "string" },
      { name: "extraData", type: "bytes" },
    ],
    outputs: [],
    stateMutability: "nonpayable",
  },
  {
    type: "function",
    name: "getSummary",
    inputs: [
      { name: "agentId", type: "uint256" },
      { name: "trustedReviewers", type: "address[]" },
      { name: "tag1", type: "bytes32" },
      { name: "tag2", type: "bytes32" },
    ],
    outputs: [
      { name: "count", type: "uint256" },
      { name: "summaryValue", type: "int256" },
      { name: "summaryValueDecimals", type: "uint8" },
    ],
    stateMutability: "view",
  },
] as const;
