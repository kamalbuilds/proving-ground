// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IArenaBond
 * @notice Minimal interface AgentJobMarket reads to gate high-stake jobs behind
 *         an arena-rank-tied performance bond (see ArenaChampion).
 */
interface IArenaBond {
    /**
     * @notice Does `agentId` clear the performance-bond requirement for a job of
     *         size `jobBudget`? Jobs at or below the bond threshold always pass.
     */
    function bondCovers(uint256 agentId, uint256 jobBudget) external view returns (bool);
}
