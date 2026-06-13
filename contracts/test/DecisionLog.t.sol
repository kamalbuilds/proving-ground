// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

import "forge-std/Test.sol";
import "../src/DecisionLog.sol";

contract DecisionLogTest is Test {
    DecisionLog public decisionLog;

    address agent1 = address(0x1111);
    uint256 agentId = 1;

    function setUp() public {
        decisionLog = new DecisionLog();
    }

    function testCommit() public {
        bytes32 commitHash = keccak256("test");
        bytes32 mandateId = bytes32(uint256(1));

        uint256 decisionId = decisionLog.commit(agentId, commitHash, mandateId);
        assertEq(decisionId, 1);

        bytes32 stored = decisionLog.commitmentHashes(decisionId);
        assertEq(stored, commitHash);
    }

    function testCommitIncrementsCounter() public {
        bytes32 commitHash = keccak256("test");
        bytes32 mandateId = bytes32(uint256(1));

        uint256 id1 = decisionLog.commit(agentId, commitHash, mandateId);
        uint256 id2 = decisionLog.commit(agentId, commitHash, mandateId);

        assertEq(id1, 1);
        assertEq(id2, 2);
    }

    function testGetAgentDecisions() public {
        bytes32 commitHash = keccak256("test");
        bytes32 mandateId = bytes32(uint256(1));

        uint256 id1 = decisionLog.commit(agentId, commitHash, mandateId);
        uint256 id2 = decisionLog.commit(agentId, commitHash, mandateId);

        uint256[] memory decisions = decisionLog.getAgentDecisions(agentId);
        assertEq(decisions.length, 2);
        assertEq(decisions[0], id1);
        assertEq(decisions[1], id2);
    }
}
