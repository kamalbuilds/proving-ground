// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/DecisionLog.sol";
import "../src/ReputationOracle.sol";
import "../src/AgentJobMarket.sol";
import "../src/PolicyFirewall.sol";
import "../src/interfaces/IERC8004Identity.sol";
import "../src/interfaces/IERC8004Reputation.sol";

// ============================================================
//  Minimal mock implementations so tests run without live
//  ERC-8004 registries on Mantle Sepolia.
// ============================================================

contract MockIdentityRegistry is IERC8004Identity {
    mapping(uint256 => address) private _owners;
    mapping(uint256 => address) private _wallets;

    function register(string calldata) external returns (uint256 agentId) {
        agentId = uint256(keccak256(abi.encode(msg.sender, block.number)));
        _owners[agentId] = msg.sender;
        _wallets[agentId] = msg.sender; // default wallet = owner
    }

    function registerFor(uint256 id, address owner_) external {
        _owners[id] = owner_;
        _wallets[id] = owner_;
    }

    function setAgentWallet(uint256 agentId, address wallet, uint256, bytes calldata) external {
        _wallets[agentId] = wallet;
    }

    function setMetadata(uint256, string calldata, string calldata) external {}

    function ownerOf(uint256 agentId) external view returns (address) {
        return _owners[agentId];
    }

    function getAgentWallet(uint256 agentId) external view returns (address) {
        return _wallets[agentId];
    }

    function tokenURI(uint256) external pure returns (string memory) { return ""; }
    function getMetadata(uint256, string calldata) external pure returns (string memory) { return ""; }
}

/// @dev Identity registry whose reads always revert, simulating an unset/wrong
///      or unavailable ERC-8004 registry at runtime. Used to prove fail-closed auth.
contract RevertingIdentityRegistry is IERC8004Identity {
    error Unavailable();

    function register(string calldata) external pure returns (uint256) { revert Unavailable(); }
    function setAgentWallet(uint256, address, uint256, bytes calldata) external pure { revert Unavailable(); }
    function setMetadata(uint256, string calldata, string calldata) external pure { revert Unavailable(); }
    function ownerOf(uint256) external pure returns (address) { revert Unavailable(); }
    function getAgentWallet(uint256) external pure returns (address) { revert Unavailable(); }
    function tokenURI(uint256) external pure returns (string memory) { revert Unavailable(); }
    function getMetadata(uint256, string calldata) external pure returns (string memory) { revert Unavailable(); }
}

contract MockReputationRegistry is IERC8004Reputation {
    mapping(uint256 => int256) public _scores;
    mapping(uint256 => uint256) public _counts;

    function giveFeedback(
        string calldata,
        uint256 agentId,
        int256 value,
        uint8,
        bytes32, bytes32, bytes32,
        string calldata,
        bytes calldata
    ) external {
        _scores[agentId] += value;
        _counts[agentId]++;
    }

    function getSummary(
        uint256 agentId,
        address[] calldata,
        bytes32,
        bytes32
    ) external view returns (uint256 count, int256 summaryValue, uint8 decimals) {
        return (_counts[agentId], _scores[agentId], 18);
    }
}

// ============================================================
//  Test Suite
// ============================================================

contract ProvingGroundTest is Test {
    // ---- Contracts ----
    DecisionLog       internal log_;
    MockReputationRegistry internal repReg;
    MockIdentityRegistry   internal idReg;
    ReputationOracle  internal oracle;
    AgentJobMarket    internal market;
    PolicyFirewall    internal firewall;

    // ---- Actors ----
    uint256 internal constant AGENT_A_ID = 1;
    uint256 internal constant AGENT_B_ID = 2;

    uint256 internal constant AGENT_A_PK = 0xA;
    uint256 internal constant AGENT_B_PK = 0xB;
    address internal agentA;
    address internal agentB;

    function setUp() public {
        agentA = vm.addr(AGENT_A_PK);
        agentB = vm.addr(AGENT_B_PK);

        // Deploy mocks
        idReg  = new MockIdentityRegistry();
        repReg = new MockReputationRegistry();

        // Register agents in mock identity registry
        idReg.registerFor(AGENT_A_ID, agentA);
        idReg.registerFor(AGENT_B_ID, agentB);

        // Deploy contracts under test
        log_    = new DecisionLog();
        oracle  = new ReputationOracle(address(repReg), address(log_), "eip155:5003:mock");
        market  = new AgentJobMarket(address(idReg), address(oracle), address(log_));
        firewall = new PolicyFirewall(address(idReg), address(oracle), address(log_));

        // Grant resolver rights
        log_.setResolver(address(market),   true);
        log_.setResolver(address(firewall), true);
    }

    // ============================================================
    //  DecisionLog: commit
    // ============================================================

    function test_commit_basic() public {
        bytes32 salt       = keccak256("salt1");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));

        vm.prank(agentA);
        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(0));

        assertEq(decisionId, 1);
        assertEq(log_.commitmentHashes(1), commitHash);

        (DecisionLog.DecisionMeta memory meta, ) = log_.getDecision(1);
        assertEq(meta.agentId, AGENT_A_ID);
        assertFalse(meta.scored);
    }

    function test_commit_increments_counter() public {
        bytes32 h = keccak256("x");
        log_.commit(AGENT_A_ID, h, bytes32(0));
        log_.commit(AGENT_A_ID, h, bytes32(0));
        assertEq(log_.decisionCounter(), 2);
    }

    function test_commit_reverts_zero_agentId() public {
        vm.expectRevert("DecisionLog: agentId zero");
        log_.commit(0, keccak256("x"), bytes32(0));
    }

    function test_commit_reverts_empty_hash() public {
        vm.expectRevert("DecisionLog: empty commit");
        log_.commit(AGENT_A_ID, bytes32(0), bytes32(0));
    }

    // ============================================================
    //  DecisionLog: reveal
    // ============================================================

    function test_reveal_valid() public {
        bytes32 salt = keccak256("mysalt");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));

        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(0));

        bytes memory sig = _sign712(AGENT_A_PK, log_.domainSeparator(), d);

        log_.reveal(decisionId, d, salt, sig, bytes32(uint256(0xDEAD)), agentA);

        (DecisionLog.DecisionMeta memory meta, ) = log_.getDecision(decisionId);
        assertGt(meta.revealBlock, 0);
        assertEq(meta.txRef, bytes32(uint256(0xDEAD)));
    }

    function test_reveal_reverts_on_tampered_decision() public {
        bytes32 salt = keccak256("s");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));
        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(0));

        // Tamper: change actionType after commit
        DecisionLog.Decision memory tampered = d;
        tampered.actionType = "HACKED";

        bytes memory sig = _sign712(AGENT_A_PK, log_.domainSeparator(), tampered);

        vm.expectRevert("DecisionLog: commit mismatch");
        log_.reveal(decisionId, tampered, salt, sig, bytes32(0), agentA);
    }

    function test_reveal_reverts_wrong_signer() public {
        bytes32 salt = keccak256("s2");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));
        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(0));

        // Sign with agentB's key but claim agentA is the wallet
        bytes memory wrongSig = _sign712(AGENT_B_PK, log_.domainSeparator(), d);

        vm.expectRevert("DecisionLog: wrong signer");
        log_.reveal(decisionId, d, salt, wrongSig, bytes32(0), agentA);
    }

    function test_reveal_reverts_double_reveal() public {
        bytes32 salt = keccak256("s3");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));
        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(0));
        bytes memory sig = _sign712(AGENT_A_PK, log_.domainSeparator(), d);

        log_.reveal(decisionId, d, salt, sig, bytes32(0), agentA);

        vm.expectRevert("DecisionLog: already revealed");
        log_.reveal(decisionId, d, salt, sig, bytes32(0), agentA);
    }

    // ============================================================
    //  DecisionLog: score
    // ============================================================

    function test_score_after_reveal() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);

        log_.score(decisionId, 8e17, 18, bytes32(uint256(1)));

        (, int128 s) = log_.getDecision(decisionId);
        assertEq(s, 8e17);

        (DecisionLog.DecisionMeta memory meta, ) = log_.getDecision(decisionId);
        assertTrue(meta.scored);
    }

    function test_score_reverts_not_revealed() public {
        bytes32 h = keccak256(abi.encode(_mockDecision(AGENT_A_ID), keccak256("x")));
        uint256 decisionId = log_.commit(AGENT_A_ID, h, bytes32(0));

        vm.expectRevert("DecisionLog: not revealed");
        log_.score(decisionId, 1e18, 18, bytes32(0));
    }

    function test_score_reverts_double_score() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);
        log_.score(decisionId, 5e17, 18, bytes32(0));

        vm.expectRevert("DecisionLog: already scored");
        log_.score(decisionId, 5e17, 18, bytes32(0));
    }

    function test_score_reverts_non_resolver() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);

        address rando = address(0xBEEF);
        vm.prank(rando);
        vm.expectRevert("DecisionLog: not resolver");
        log_.score(decisionId, 5e17, 18, bytes32(0));
    }

    // ============================================================
    //  ReputationOracle
    // ============================================================

    function test_oracle_neutral_for_new_agent() public {
        uint256 score = oracle.getAgentScore(999); // no data
        assertEq(score, uint256(oracle.NEUTRAL_SCORE()));
    }

    function test_oracle_reflects_decision_scores() public {
        // Give agent A a perfect decision
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);
        log_.score(decisionId, 1e18, 18, bytes32(0));

        uint256 score = oracle.getAgentScore(AGENT_A_ID);
        // With 1 perfect decision and no ERC-8004 feedback, should be close to 1e18
        assertGt(score, 8e17);
    }

    function test_oracle_negative_decision_lowers_score() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);
        log_.score(decisionId, -1e18, 18, bytes32(0));

        uint256 score = oracle.getAgentScore(AGENT_A_ID);
        assertLt(score, 2e17); // less than 0.2 * 1e18
    }

    /// H1 boundary: a single perfect decision must produce EXACTLY 1e18, never above.
    function test_oracle_perfect_decision_is_exactly_one() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);
        log_.score(decisionId, 1e18, 18, bytes32(0));

        uint256 score = oracle.getAgentScore(AGENT_A_ID);
        assertEq(score, 1e18);
        assertLe(score, 1e18); // invariant: never exceeds the ceiling
    }

    /// H1 boundary: a single worst decision must produce EXACTLY 0.
    function test_oracle_worst_decision_is_exactly_zero() public {
        uint256 decisionId = _commitAndReveal(AGENT_A_ID, AGENT_A_PK, agentA);
        log_.score(decisionId, -1e18, 18, bytes32(0));

        uint256 score = oracle.getAgentScore(AGENT_A_ID);
        assertEq(score, 0);
    }

    // ============================================================
    //  AgentJobMarket: full ACP loop
    // ============================================================

    function test_full_job_lifecycle() public {
        // 1. Post job
        vm.deal(agentA, 1 ether);
        vm.prank(agentA);
        uint256 jobId = market.postJob(
            AGENT_A_ID,
            "ipfs://spec",
            0.5 ether,
            0 // minScore = 0 (new agent ok)
        );
        assertEq(jobId, 1);

        // 2. Bid (agentB commits terms)
        bytes32 termsHash = keccak256("agreed terms");
        vm.prank(agentB);
        market.commitBid(jobId, AGENT_B_ID, termsHash);

        AgentJobMarket.Job memory job = market.getJob(jobId);
        assertEq(job.workerId, AGENT_B_ID);
        assertEq(uint8(job.status), uint8(AgentJobMarket.JobStatus.Negotiating));

        // 3. Fund escrow
        vm.prank(agentA);
        market.fund{value: 0.1 ether}(jobId);
        job = market.getJob(jobId);
        assertEq(uint8(job.status), uint8(AgentJobMarket.JobStatus.Active));
        assertEq(job.escrowed, 0.1 ether);

        // 4. Deliver
        vm.prank(agentB);
        market.deliver(jobId, keccak256("delivery proof"));
        job = market.getJob(jobId);
        assertEq(uint8(job.status), uint8(AgentJobMarket.JobStatus.Delivered));

        // 5. Evaluate (poster approves)
        uint256 agentBBalBefore = agentB.balance;
        vm.prank(agentA);
        market.evaluate(jobId, 0, 1e18);

        assertEq(agentB.balance - agentBBalBefore, 0.1 ether);
        job = market.getJob(jobId);
        assertEq(uint8(job.status), uint8(AgentJobMarket.JobStatus.Complete));
    }

    function test_job_dispute_and_refund() public {
        vm.deal(agentA, 1 ether);

        vm.prank(agentA);
        uint256 jobId = market.postJob(AGENT_A_ID, "ipfs://spec2", 0.2 ether, 0);

        vm.prank(agentB);
        market.commitBid(jobId, AGENT_B_ID, keccak256("terms2"));

        vm.prank(agentA);
        market.fund{value: 0.2 ether}(jobId);

        vm.prank(agentB);
        market.deliver(jobId, keccak256("bad work"));

        // Poster disputes
        vm.prank(agentA);
        market.dispute(jobId);

        // Poster refunds
        uint256 balBefore = agentA.balance;
        vm.prank(agentA);
        market.refund(jobId);

        assertEq(agentA.balance - balBefore, 0.2 ether);
    }

    function test_job_minScore_gate() public {
        // Set agentB oracle score to 0 (no history)
        vm.deal(agentA, 1 ether);

        vm.prank(agentA);
        uint256 jobId = market.postJob(
            AGENT_A_ID,
            "ipfs://score-gate",
            0.1 ether,
            9e17  // require score >= 0.9e18
        );

        // agentB has neutral score (5e17), below threshold
        vm.prank(agentB);
        vm.expectRevert("JobMarket: score too low");
        market.commitBid(jobId, AGENT_B_ID, keccak256("terms"));
    }

    // ============================================================
    //  PolicyFirewall
    // ============================================================

    function test_firewall_allows_by_default() public {
        vm.prank(agentA);
        (bool allowed, , ) = firewall.checkAction(
            AGENT_A_ID,
            address(0xCAFE),
            0.01 ether,
            0,
            bytes32(0),
            bytes32(0)
        );
        assertTrue(allowed);
    }

    function test_firewall_denylist_blocks() public {
        address badActor = address(0xBAD);

        vm.prank(agentA);
        firewall.setDenylist(AGENT_A_ID, badActor, true);

        vm.prank(agentA);
        (bool allowed, string memory reason, ) = firewall.checkAction(
            AGENT_A_ID,
            badActor,
            0,
            0,
            bytes32(0),
            bytes32(0)
        );
        assertFalse(allowed);
        assertEq(reason, "DENYLIST");
    }

    function test_firewall_allowlist_bypasses_policy() public {
        address goodActor = address(0x600D);

        vm.prank(agentA);
        firewall.setAllowlist(AGENT_A_ID, goodActor, true);

        // Set very restrictive policy
        vm.prank(agentA);
        firewall.setPolicy(AGENT_A_ID, 1, 1, 1000, 0);

        // But allowlisted address bypasses it
        vm.prank(agentA);
        (bool allowed, , ) = firewall.checkAction(
            AGENT_A_ID,
            goodActor,
            1 ether,  // way above limit
            0,
            bytes32(0),
            bytes32(0)
        );
        assertTrue(allowed);
    }

    function test_firewall_tx_limit_enforced() public {
        vm.prank(agentA);
        firewall.setPolicy(
            AGENT_A_ID,
            0.05 ether,   // maxTxValue
            1 ether,      // sessionBudget
            1000,         // sessionLength
            0             // no counterparty score check
        );

        vm.prank(agentA);
        (bool allowed, string memory reason, ) = firewall.checkAction(
            AGENT_A_ID,
            address(0xABC),
            0.1 ether,   // exceeds limit
            0,
            bytes32(0),
            bytes32(0)
        );
        assertFalse(allowed);
        assertEq(reason, "TX_LIMIT");
    }

    function test_firewall_session_budget_enforced() public {
        vm.prank(agentA);
        firewall.setPolicy(
            AGENT_A_ID,
            0.5 ether,   // maxTxValue
            0.1 ether,   // sessionBudget = 0.1 ETH total
            10000,
            0
        );

        // First tx uses 0.09 ETH — ok
        vm.prank(agentA);
        (bool ok, , ) = firewall.checkAction(
            AGENT_A_ID, address(0xABC), 0.09 ether, 0, bytes32(0), bytes32(0)
        );
        assertTrue(ok);

        // Second tx tries 0.02 ETH — would exceed 0.1 budget
        vm.prank(agentA);
        (bool ok2, string memory r2, ) = firewall.checkAction(
            AGENT_A_ID, address(0xABC), 0.02 ether, 0, bytes32(0), bytes32(0)
        );
        assertFalse(ok2);
        assertEq(r2, "SESSION_BUDGET");
    }

    function test_firewall_counterparty_score_gate() public {
        vm.prank(agentA);
        firewall.setPolicy(
            AGENT_A_ID,
            1 ether,
            10 ether,
            10000,
            8e17  // require counterparty score >= 0.8e18
        );

        // agentB has neutral score (0.5e18), below 0.8e18
        vm.prank(agentA);
        (bool allowed, string memory reason, ) = firewall.checkAction(
            AGENT_A_ID,
            agentB,
            0.01 ether,
            AGENT_B_ID,
            bytes32(0),
            bytes32(0)
        );
        assertFalse(allowed);
        assertEq(reason, "COUNTERPARTY_SCORE");
    }

    // ============================================================
    //  C3: fail-closed authorisation on registry revert
    // ============================================================

    /// When the identity registry reverts, postJob must DENY (not silently allow).
    function test_jobmarket_fails_closed_on_registry_revert() public {
        RevertingIdentityRegistry badReg = new RevertingIdentityRegistry();
        AgentJobMarket m2 = new AgentJobMarket(address(badReg), address(oracle), address(log_));

        vm.deal(agentA, 1 ether);
        vm.prank(agentA);
        vm.expectRevert("JobMarket: not agent owner");
        m2.postJob(AGENT_A_ID, "ipfs://x", 0.1 ether, 0);
    }

    /// When the identity registry reverts, checkAction must DENY (not silently allow).
    function test_firewall_fails_closed_on_registry_revert() public {
        RevertingIdentityRegistry badReg = new RevertingIdentityRegistry();
        PolicyFirewall fw2 = new PolicyFirewall(address(badReg), address(oracle), address(log_));

        vm.prank(agentA);
        vm.expectRevert("Firewall: not agent owner");
        fw2.checkAction(AGENT_A_ID, address(0xCAFE), 0.01 ether, 0, bytes32(0), bytes32(0));
    }

    // ============================================================
    //  H3 / H4: DecisionLog binds to on-chain registered wallet
    // ============================================================

    /// With a registry bound, commit() must reject a caller that is not the
    /// agent's registered wallet (and not a resolver).
    function test_decisionlog_commit_requires_registered_wallet() public {
        DecisionLog bound = new DecisionLog();
        bound.setIdentityRegistry(address(idReg));

        bytes32 h = keccak256("commit");

        // Stranger cannot commit for AGENT_A_ID
        vm.prank(address(0xBEEF));
        vm.expectRevert("DecisionLog: not agent wallet");
        bound.commit(AGENT_A_ID, h, bytes32(0));

        // The registered wallet (agentA) can
        vm.prank(agentA);
        uint256 id = bound.commit(AGENT_A_ID, h, bytes32(0));
        assertEq(id, 1);
    }

    /// With a registry bound, reveal() recovers against the ON-CHAIN registered
    /// wallet and ignores a caller-supplied spoofed wallet.
    function test_decisionlog_reveal_binds_to_registered_wallet() public {
        DecisionLog bound = new DecisionLog();
        bound.setIdentityRegistry(address(idReg));

        bytes32 salt = keccak256("bindsalt");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        bytes32 commitHash = keccak256(abi.encode(d, salt));

        vm.prank(agentA);
        uint256 id = bound.commit(AGENT_A_ID, commitHash, bytes32(0));

        // Sign with agentB's key but pass agentB as the "wallet": must still fail,
        // because the contract binds to AGENT_A_ID's registered wallet (agentA).
        bytes memory wrongSig = _sign712(AGENT_B_PK, bound.domainSeparator(), d);
        vm.expectRevert("DecisionLog: wrong signer");
        bound.reveal(id, d, salt, wrongSig, bytes32(0), agentB);

        // Correct signature by agentA succeeds even if caller passes a spoofed wallet.
        bytes memory rightSig = _sign712(AGENT_A_PK, bound.domainSeparator(), d);
        bound.reveal(id, d, salt, rightSig, bytes32(uint256(0xABCD)), address(0xDEAD));

        (DecisionLog.DecisionMeta memory meta, ) = bound.getDecision(id);
        assertGt(meta.revealBlock, 0);
    }

    // ============================================================
    //  H5: Active escrow refund is timelocked
    // ============================================================

    function test_refund_active_is_timelocked() public {
        vm.deal(agentA, 1 ether);

        vm.prank(agentA);
        uint256 jobId = market.postJob(AGENT_A_ID, "ipfs://t", 0.2 ether, 0);

        vm.prank(agentB);
        market.commitBid(jobId, AGENT_B_ID, keccak256("terms"));

        vm.prank(agentA);
        market.fund{value: 0.2 ether}(jobId);

        // Immediate refund of an Active job is blocked by the timelock.
        vm.prank(agentA);
        vm.expectRevert("JobMarket: refund timelock");
        market.refund(jobId);

        // After REFUND_DELAY blocks, the poster can reclaim.
        vm.roll(block.number + market.REFUND_DELAY());
        uint256 balBefore = agentA.balance;
        vm.prank(agentA);
        market.refund(jobId);
        assertEq(agentA.balance - balBefore, 0.2 ether);
    }

    // ============================================================
    //  Integration: full benchmark loop
    // ============================================================

    function test_full_benchmark_loop() public {
        // Agent A commits a decision, signs it, reveals, gets scored, oracle updates
        bytes32 salt = keccak256("benchsalt");
        DecisionLog.Decision memory d = _mockDecision(AGENT_A_ID);
        d.actionType = "swap";
        d.alloraInferenceId = keccak256("allora-run-1");

        bytes32 commitHash = keccak256(abi.encode(d, salt));
        uint256 decisionId = log_.commit(AGENT_A_ID, commitHash, bytes32(uint256(42)));

        bytes memory sig = _sign712(AGENT_A_PK, log_.domainSeparator(), d);
        log_.reveal(decisionId, d, salt, sig, keccak256("swap-tx"), agentA);

        log_.score(decisionId, 9e17, 18, keccak256("price-delta-proof"));

        // Oracle now has data
        uint256 oracleScore = oracle.getAgentScore(AGENT_A_ID);
        assertGt(oracleScore, 8e17);

        // getScoredCount
        assertEq(log_.getScoredCount(AGENT_A_ID), 1);

        // Detail view works
        (, , uint256 scoredCount, , uint256 composite) = oracle.getAgentScoreDetail(AGENT_A_ID);
        assertEq(scoredCount, 1);
        assertGt(composite, 8e17);
    }

    // ============================================================
    //  Helpers
    // ============================================================

    function _mockDecision(uint256 agentId)
        internal
        pure
        returns (DecisionLog.Decision memory)
    {
        return DecisionLog.Decision({
            agentId:          agentId,
            mandateId:        bytes32(uint256(1)),
            actionType:       "test",
            payload:          abi.encode("payload"),
            alloraInferenceId: bytes32(0),
            modelRunId:       "gpt-4o-run-0001"
        });
    }

    function _commitAndReveal(
        uint256 agentId,
        uint256 pk,
        address wallet
    ) internal returns (uint256 decisionId) {
        bytes32 salt = keccak256(abi.encode(agentId, block.timestamp));
        DecisionLog.Decision memory d = _mockDecision(agentId);
        bytes32 commitHash = keccak256(abi.encode(d, salt));
        decisionId = log_.commit(agentId, commitHash, bytes32(0));
        bytes memory sig = _sign712(pk, log_.domainSeparator(), d);
        log_.reveal(decisionId, d, salt, sig, bytes32(0), wallet);
    }

    /**
     * @dev Build the EIP-712 digest and sign it with the given private key.
     */
    function _sign712(
        uint256 pk,
        bytes32 domainSep,
        DecisionLog.Decision memory d
    ) internal pure returns (bytes memory sig) {
        bytes32 structHash = keccak256(
            abi.encode(
                keccak256(
                    "Decision(uint256 agentId,bytes32 mandateId,string actionType,bytes payload,bytes32 alloraInferenceId,string modelRunId)"
                ),
                d.agentId,
                d.mandateId,
                keccak256(bytes(d.actionType)),
                keccak256(d.payload),
                d.alloraInferenceId,
                keccak256(bytes(d.modelRunId))
            )
        );
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", domainSep, structHash));
        (uint8 v, bytes32 r, bytes32 s_) = vm.sign(pk, digest);
        sig = abi.encodePacked(r, s_, v);
    }
}
