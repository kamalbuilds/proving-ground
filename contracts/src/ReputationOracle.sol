// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IERC8004Reputation.sol";
import "./DecisionLog.sol";

/**
 * @title ReputationOracle
 * @notice Aggregated "credit score" for ERC-8004 agents on Mantle.
 *
 * getAgentScore(agentId) = weighted blend of:
 *   • ERC-8004 Reputation Registry's getSummary() raw feedback
 *   • DecisionLog outcome scores (revealed + scored decisions)
 *
 * Score range: 0 – 1e18  (1e18 = perfect; 5e17 = neutral start)
 *
 * The oracle is the primary gating mechanism consumed by:
 *   • AgentJobMarket.postJob (minScore parameter)
 *   • PolicyFirewall (reputation-gated spend caps)
 *   • Any off-chain SDK call via the REST wrapper in the agent runtime
 *
 * Attribution:
 *   Feedback aggregation pattern absorbed from murrlincoln/anet
 *   src/core/registry/reputation.ts (MIT) and
 *   agent0lab/agent0-ts src/core/feedback-manager.ts (MIT).
 */
contract ReputationOracle {
    // ========== Constants ==========

    /// @dev Weights for the two data sources (basis points, must sum to 10_000).
    uint256 public constant ERC8004_WEIGHT_BPS = 4_000; // 40 % raw feedback
    uint256 public constant DECISION_WEIGHT_BPS = 6_000; // 60 % decision outcomes

    /// @dev Neutral starting score (returned for agents with no data).
    int256 public constant NEUTRAL_SCORE = 5e17; // 0.5 * 1e18

    /// @dev Maximum absolute decision score expected from DecisionLog (±1e18).
    int256 public constant MAX_DECISION_SCORE = 1e18;

    /// @dev Bound the decision-score scan to the most recent N decisions so
    ///      getAgentScore stays gas-bounded even when called inside the
    ///      state-mutating commitBid / checkAction paths (prevents gas DoS).
    uint256 public constant MAX_DECISION_SCAN = 64;

    // ========== State ==========

    IERC8004Reputation public immutable reputationRegistry;
    DecisionLog        public immutable decisionLog;

    string public schemaId; // e.g. "eip155:5003:0x8004BAa17C55a88189AE136b182e5fdA19dE9b63"

    address public owner;

    // ========== Events ==========

    event SchemaIdUpdated(string newSchemaId);

    // ========== Constructor ==========

    /**
     * @param _reputationRegistry  ERC-8004 Reputation Registry address on Mantle.
     * @param _decisionLog         DecisionLog contract address.
     * @param _schemaId            Chain-scoped schema id for getSummary calls.
     */
    constructor(
        address _reputationRegistry,
        address _decisionLog,
        string memory _schemaId
    ) {
        require(_reputationRegistry != address(0), "Oracle: zero repRegistry");
        require(_decisionLog != address(0),        "Oracle: zero decisionLog");

        reputationRegistry = IERC8004Reputation(_reputationRegistry);
        decisionLog        = DecisionLog(_decisionLog);
        schemaId           = _schemaId;
        owner              = msg.sender;
    }

    // ========== Admin ==========

    function setSchemaId(string calldata _schemaId) external {
        require(msg.sender == owner, "Oracle: not owner");
        schemaId = _schemaId;
        emit SchemaIdUpdated(_schemaId);
    }

    // ========== Core View ==========

    /**
     * @notice Compute the composite agent score.
     *
     * Algorithm:
     *   1. Read ERC-8004 raw feedback summary (getSummary, all reviewers, no tag filter).
     *      Normalise summaryValue to [0, 1e18]: clamp raw to [-1e18, +1e18] then map to [0, 1e18].
     *   2. Read DecisionLog scored decisions; compute mean normalised score across them.
     *      Each decision score is already in [-1e18, +1e18] from the resolver.
     *      Map to [0, 1e18].
     *   3. Blend: score = (erc8004Component * ERC8004_WEIGHT + decisionComponent * DECISION_WEIGHT)
     *                     / 10_000.
     *   4. If either source has zero data, use 100% weight from the other.
     *   5. If both empty, return NEUTRAL_SCORE.
     *
     * @param agentId ERC-8004 agent token id.
     * @return score  Composite score in [0, 1e18].
     */
    function getAgentScore(uint256 agentId) external view returns (uint256 score) {
        (uint256 erc8004Component, bool hasErc8004) = _erc8004Component(agentId);
        (uint256 decisionComponent, bool hasDecision) = _decisionComponent(agentId);

        if (!hasErc8004 && !hasDecision) {
            return uint256(NEUTRAL_SCORE);
        }
        if (!hasErc8004) {
            return decisionComponent;
        }
        if (!hasDecision) {
            return erc8004Component;
        }

        score = (erc8004Component * ERC8004_WEIGHT_BPS + decisionComponent * DECISION_WEIGHT_BPS)
            / 10_000;
    }

    /**
     * @notice Detailed breakdown for the frontend decision inspector.
     * @return rawFeedbackCount   Number of ERC-8004 feedback entries.
     * @return rawFeedbackValue   Aggregated feedback value (int256).
     * @return scoredDecisions    Number of scored DecisionLog entries.
     * @return meanDecisionScore  Mean decision score in [-1e18, 1e18] (int256).
     * @return compositeScore     Final blended score in [0, 1e18].
     */
    function getAgentScoreDetail(uint256 agentId)
        external
        view
        returns (
            uint256 rawFeedbackCount,
            int256  rawFeedbackValue,
            uint256 scoredDecisions,
            int256  meanDecisionScore,
            uint256 compositeScore
        )
    {
        // Only call reputationRegistry if it has code (see _erc8004Component guard)
        if (address(reputationRegistry).code.length > 0) {
            address[] memory noFilter = new address[](0);
            try reputationRegistry.getSummary(agentId, noFilter, bytes32(0), bytes32(0))
                returns (uint256 count, int256 summaryValue, uint8)
            {
                rawFeedbackCount = count;
                rawFeedbackValue = summaryValue;
            } catch {
                // skip
            }
        }

        (meanDecisionScore, scoredDecisions) = _meanDecisionScore(agentId);
        compositeScore = this.getAgentScore(agentId);
    }

    // ========== Internals ==========

    function _erc8004Component(uint256 agentId)
        internal
        view
        returns (uint256 component, bool hasData)
    {
        // Guard: if the reputation registry has no code (e.g. on a fresh testnet before
        // the ERC-8004 registry is deployed), skip silently so the oracle still works
        // with decision-only data. Without this guard, try/catch does NOT protect against
        // ABI decoding failures on empty-code calls (EVM returns empty bytes, Solidity
        // decoding raises a panic revert that propagates through the try/catch).
        if (address(reputationRegistry).code.length == 0) {
            return (0, false);
        }
        address[] memory noFilter = new address[](0);
        try reputationRegistry.getSummary(agentId, noFilter, bytes32(0), bytes32(0))
            returns (uint256 count, int256 summaryValue, uint8 /*decimals*/)
        {
            if (count == 0) return (0, false);
            hasData = true;
            // Normalise summaryValue from [-1e18, +1e18] to [0, 1e18]
            component = _normalise(summaryValue, MAX_DECISION_SCORE);
        } catch {
            return (0, false);
        }
    }

    function _decisionComponent(uint256 agentId)
        internal
        view
        returns (uint256 component, bool hasData)
    {
        (int256 mean, uint256 count) = _meanDecisionScore(agentId);
        if (count == 0) return (0, false);
        hasData   = true;
        component = _normalise(mean, MAX_DECISION_SCORE);
    }

    /**
     * @dev Compute the mean score across the most recent scored decisions for agentId.
     *      Scans at most MAX_DECISION_SCAN of the newest decisions so this view stays
     *      gas-bounded when invoked inside state-mutating calls (commitBid / checkAction).
     *      Returns (0, 0) if no scored decisions exist in the scanned window.
     */
    function _meanDecisionScore(uint256 agentId)
        internal
        view
        returns (int256 mean, uint256 count)
    {
        uint256[] memory ids = decisionLog.getAgentDecisions(agentId);
        uint256 len = ids.length;
        // Start index for the most-recent window of up to MAX_DECISION_SCAN entries.
        uint256 start = len > MAX_DECISION_SCAN ? len - MAX_DECISION_SCAN : 0;
        int256 total;
        for (uint256 i = start; i < len; i++) {
            (DecisionLog.DecisionMeta memory meta, int128 s) = decisionLog.getDecision(ids[i]);
            if (meta.scored) {
                total += int256(s);
                count++;
            }
        }
        if (count > 0) {
            mean = total / int256(count);
        }
    }

    /**
     * @dev Map a signed value in [-maxAbs, +maxAbs] to [0, 1e18].
     *      Values outside the range are clamped.
     */
    function _normalise(int256 value, int256 maxAbs)
        internal
        pure
        returns (uint256)
    {
        if (value >= maxAbs)  return 1e18;  // perfect score clamps to the [0,1e18] ceiling
        if (value <= -maxAbs) return 0;     // worst score clamps to the floor
        // map [-maxAbs, +maxAbs] to [0, 2*maxAbs] then to [0, 1e18]
        uint256 shifted = uint256(value + maxAbs);            // [0, 2*maxAbs]
        return (shifted * 1e18) / uint256(maxAbs * 2);        // [0, 1e18]
    }
}
