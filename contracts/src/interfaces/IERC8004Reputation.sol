// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IERC8004Reputation
 * @notice Minimal interface for the ERC-8004 Reputation Registry.
 *
 * Canonical mainnet address : 0x8004BAa17C55a88189AE136b182e5fdA19dE9b63
 * Self-deploy to Mantle Sepolia via SAFE Singleton Factory CREATE2 vanity flow.
 *
 * ABI source: erc-8004/erc-8004-contracts (MIT)
 * Signatures absorbed from: murrlincoln/anet src/core/registry/reputation.ts (MIT)
 *                           agent0lab/agent0-ts src/core/feedback-manager.ts (MIT)
 */
interface IERC8004Reputation {
    /**
     * @notice Write a feedback record for an agent.
     * @param schemaId          Chain-scoped schema id, e.g. "eip155:5003:<identityRegistryAddress>".
     * @param agentId           ERC-8004 agent token id.
     * @param value             Raw feedback value (int256 to allow negative).
     * @param valueDecimals     Decimals for the value.
     * @param tag1              Primary feedback tag (e.g. "trade_quality").
     * @param tag2              Secondary feedback tag (e.g. "mandate_adherence").
     * @param ref               External reference (decision id or tx hash as bytes32).
     * @param feedbackURI       IPFS/HTTPS URI with extended feedback detail.
     * @param extraData         Arbitrary extra bytes for future extensions.
     */
    function giveFeedback(
        string  calldata schemaId,
        uint256          agentId,
        int256           value,
        uint8            valueDecimals,
        bytes32          tag1,
        bytes32          tag2,
        bytes32          ref,
        string  calldata feedbackURI,
        bytes   calldata extraData
    ) external;

    /**
     * @notice Read the aggregate reputation summary for an agent.
     * @param agentId         ERC-8004 agent token id.
     * @param trustedReviewers Array of reviewer addresses (empty = all reviewers).
     * @param tag1            Filter by tag1 (bytes32(0) = unfiltered).
     * @param tag2            Filter by tag2 (bytes32(0) = unfiltered).
     * @return count          Number of feedback records in the filter.
     * @return summaryValue   Aggregated value.
     * @return summaryDecimals Decimals of summaryValue.
     */
    function getSummary(
        uint256          agentId,
        address[] calldata trustedReviewers,
        bytes32          tag1,
        bytes32          tag2
    )
        external
        view
        returns (
            uint256 count,
            int256  summaryValue,
            uint8   summaryDecimals
        );
}
