// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "forge-std/Test.sol";
import "../src/ArenaChampion.sol";
import "../src/DecisionLog.sol";
import "../src/ReputationOracle.sol";
import "../src/AgentJobMarket.sol";
import "../src/interfaces/IERC8004Identity.sol";
import "../src/interfaces/IERC8004Reputation.sol";

// ── Minimal mocks (mirror ProvinceGround.t.sol) ──────────────────────────────

contract MockIdentityRegistry is IERC8004Identity {
    mapping(uint256 => address) private _owners;
    mapping(uint256 => address) private _wallets;

    function register(string calldata) external returns (uint256) { return 0; }
    function registerFor(uint256 id, address owner_) external {
        _owners[id] = owner_;
        _wallets[id] = owner_;
    }
    function setAgentWallet(uint256 id, address w, uint256, bytes calldata) external { _wallets[id] = w; }
    function setMetadata(uint256, string calldata, string calldata) external {}
    function ownerOf(uint256 id) external view returns (address) { return _owners[id]; }
    function getAgentWallet(uint256 id) external view returns (address) { return _wallets[id]; }
    function tokenURI(uint256) external pure returns (string memory) { return ""; }
    function getMetadata(uint256, string calldata) external pure returns (string memory) { return ""; }
}

contract MockReputationRegistry is IERC8004Reputation {
    mapping(uint256 => int256) public _scores;
    mapping(uint256 => uint256) public _counts;
    function giveFeedback(string calldata, uint256 id, int256 v, uint8, bytes32, bytes32, bytes32, string calldata, bytes calldata) external {
        _scores[id] += v; _counts[id]++;
    }
    function getSummary(uint256 id, address[] calldata, bytes32, bytes32) external view returns (uint256, int256, uint8) {
        return (_counts[id], _scores[id], 18);
    }
}

// ── Arena test suite ─────────────────────────────────────────────────────────

contract ArenaChampionTest is Test {
    DecisionLog            internal log_;
    MockReputationRegistry internal repReg;
    MockIdentityRegistry   internal idReg;
    ReputationOracle       internal oracle;
    AgentJobMarket         internal market;
    ArenaChampion          internal arena;

    // three agents seeded into the arena
    uint256 internal constant A1 = 11;
    uint256 internal constant A2 = 22;
    uint256 internal constant A3 = 33;

    uint256 internal constant PK1 = 0xA1;
    uint256 internal constant PK2 = 0xA2;
    uint256 internal constant PK3 = 0xA3;

    address internal w1;
    address internal w2;
    address internal w3;

    // bond params
    uint256 internal constant BOND_THRESHOLD = 0.1 ether;
    uint256 internal constant MIN_ARENA_REP  = 1e18; // must hold >= seed to bond

    function setUp() public {
        w1 = vm.addr(PK1);
        w2 = vm.addr(PK2);
        w3 = vm.addr(PK3);

        idReg  = new MockIdentityRegistry();
        repReg = new MockReputationRegistry();

        idReg.registerFor(A1, w1);
        idReg.registerFor(A2, w2);
        idReg.registerFor(A3, w3);

        log_   = new DecisionLog();
        oracle = new ReputationOracle(address(repReg), address(log_), "eip155:5003:mock");
        market = new AgentJobMarket(address(idReg), address(oracle), address(log_));

        arena = new ArenaChampion(
            address(idReg),
            address(oracle),
            address(log_),
            BOND_THRESHOLD,
            MIN_ARENA_REP
        );

        // Arena needs to read revealed decisions; DecisionLog is open for reveal
        // (commit caller-auth only kicks in when an identity registry is bound on
        // the log itself; here it is unbound so any caller can commit, matching
        // the isolated unit-test fixture).
        market.setArena(address(arena));
    }

    // ── Enrollment ───────────────────────────────────────────────────────────

    function test_enroll_seeds_reputation_and_roster() public {
        vm.prank(w1); arena.enroll(A1);
        assertTrue(arena.enrolled(A1));
        assertEq(arena.arenaReputation(A1), 1e18);
        assertEq(arena.rosterSize(), 1);
    }

    function test_enroll_reverts_not_owner() public {
        vm.prank(w2);
        vm.expectRevert("Arena: not agent owner");
        arena.enroll(A1);
    }

    function test_enroll_reverts_double() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w1);
        vm.expectRevert("Arena: already enrolled");
        arena.enroll(A1);
    }

    // ── Round + submission ───────────────────────────────────────────────────

    function _openRound() internal returns (uint256 roundId, int256[] memory ref) {
        ref = new int256[](5);
        ref[0] = 120;  // +1.20%
        ref[1] = -80;  // -0.80%
        ref[2] = 200;  // +2.00%
        ref[3] = 50;   // +0.50%
        ref[4] = -30;  // -0.30%
        roundId = arena.openRound(ref);
    }

    /// @dev commit+reveal a real EIP-712-signed decision and return its id.
    function _commitReveal(uint256 agentId, uint256 pk, address wallet) internal returns (uint256 decisionId) {
        DecisionLog.Decision memory d = DecisionLog.Decision({
            agentId: agentId,
            mandateId: bytes32(uint256(7)),
            actionType: "benchmark",
            payload: abi.encode(agentId, block.number),
            alloraInferenceId: bytes32(0),
            modelRunId: "free-llama-3.3-70b"
        });
        bytes32 salt = keccak256(abi.encode(agentId, "salt"));
        bytes32 commitHash = keccak256(abi.encode(d, salt));
        decisionId = log_.commit(agentId, commitHash, bytes32(0));
        bytes memory sig = _sign(pk, d);
        log_.reveal(decisionId, d, salt, sig, bytes32(uint256(0xBEEF)), wallet);
    }

    function _sign(uint256 pk, DecisionLog.Decision memory d) internal view returns (bytes memory) {
        bytes32 structHash = keccak256(abi.encode(
            keccak256("Decision(uint256 agentId,bytes32 mandateId,string actionType,bytes payload,bytes32 alloraInferenceId,string modelRunId)"),
            d.agentId, d.mandateId, keccak256(bytes(d.actionType)),
            keccak256(d.payload), d.alloraInferenceId, keccak256(bytes(d.modelRunId))
        ));
        bytes32 digest = keccak256(abi.encodePacked("\x19\x01", log_.domainSeparator(), structHash));
        (uint8 v, bytes32 r, bytes32 s) = vm.sign(pk, digest);
        return abi.encodePacked(r, s, v);
    }

    function _submit(uint256 roundId, uint256 agentId, uint256 pk, address wallet, int256[] memory preds) internal {
        uint256 dId = _commitReveal(agentId, pk, wallet);
        vm.prank(wallet);
        arena.submitBenchmark(roundId, agentId, preds, dId);
    }

    function test_open_round_requires_min_periods() public {
        int256[] memory tooFew = new int256[](2);
        vm.expectRevert("Arena: too few periods");
        arena.openRound(tooFew);
    }

    function test_submit_computes_onchain_score() public {
        vm.prank(w1); arena.enroll(A1);
        (uint256 roundId, int256[] memory ref) = _openRound();

        // perfect predictor: predictions == reference
        _submit(roundId, A1, PK1, w1, ref);

        (, int256 score,, bool exists) = arena.getSubmission(roundId, A1);
        assertTrue(exists);
        // perfect prediction captures full reference return with reference vol;
        // score must be a finite WAD value (non-zero given the reference mean > 0).
        assertGt(score, int256(0));
    }

    function test_submit_reverts_unrevealed_decision() public {
        vm.prank(w1); arena.enroll(A1);
        (uint256 roundId, int256[] memory ref) = _openRound();

        // commit but do NOT reveal
        DecisionLog.Decision memory d = DecisionLog.Decision({
            agentId: A1, mandateId: bytes32(0), actionType: "x",
            payload: "", alloraInferenceId: bytes32(0), modelRunId: "m"
        });
        uint256 dId = log_.commit(A1, keccak256(abi.encode(d, bytes32(0))), bytes32(0));

        vm.prank(w1);
        vm.expectRevert("Arena: decision not revealed");
        arena.submitBenchmark(roundId, A1, ref, dId);
    }

    // ── Challenge: auto-siphon + leaderboard reorder ─────────────────────────

    function test_challenge_siphons_and_reorders() public {
        // enroll all three
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);
        vm.prank(w3); arena.enroll(A3);

        (uint256 roundId, int256[] memory ref) = _openRound();

        // A1: perfect predictor (predictions == reference) -> best score
        _submit(roundId, A1, PK1, w1, ref);

        // A2: poor predictor (predicts zeros) -> worse score
        int256[] memory bad = new int256[](5);
        _submit(roundId, A2, PK2, w2, bad);

        // A3: middling predictor (half the reference)
        int256[] memory mid = new int256[](5);
        for (uint256 i = 0; i < 5; i++) mid[i] = ref[i] / 2;
        _submit(roundId, A3, PK3, w3, mid);

        // sanity: all start at seed
        assertEq(arena.arenaReputation(A1), 1e18);
        assertEq(arena.arenaReputation(A2), 1e18);

        // A1 challenges A2; A1 should win and siphon reputation
        vm.prank(w1);
        uint256 cId = arena.challenge(roundId, A1, A2);
        assertEq(cId, 1);

        assertGt(arena.arenaReputation(A1), 1e18, "winner gains");
        assertLt(arena.arenaReputation(A2), 1e18, "loser loses");
        // zero-sum: total conserved
        assertEq(
            arena.arenaReputation(A1) + arena.arenaReputation(A2),
            2e18,
            "zero-sum conserved"
        );

        // leaderboard: A1 is now rank 1
        (uint256[] memory ids, uint256[] memory reps) = arena.leaderboard();
        assertEq(ids[0], A1, "A1 is rank 1");
        assertGe(reps[0], reps[1]);

        // grand champion
        (uint256 champId, uint256 champRep) = arena.grandChampion();
        assertEq(champId, A1);
        assertEq(champRep, arena.arenaReputation(A1));

        // on-chain roster reordered: index 0 is A1
        assertEq(arena.roster(0), A1, "roster reordered on-chain");
    }

    function test_challenge_worse_agent_cannot_drain_better() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);
        (uint256 roundId, int256[] memory ref) = _openRound();

        _submit(roundId, A1, PK1, w1, ref);           // perfect
        int256[] memory bad = new int256[](5);
        _submit(roundId, A2, PK2, w2, bad);           // poor

        // A2 (worse) challenges A1 (better): A1 still wins, A2 still loses rep.
        vm.prank(w2);
        arena.challenge(roundId, A2, A1);

        assertGt(arena.arenaReputation(A1), 1e18, "better agent still gains");
        assertLt(arena.arenaReputation(A2), 1e18, "worse challenger still loses");
    }

    function test_challenge_tie_no_movement() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);
        (uint256 roundId, int256[] memory ref) = _openRound();

        // identical predictions -> identical score -> tie
        _submit(roundId, A1, PK1, w1, ref);
        _submit(roundId, A2, PK2, w2, ref);

        vm.prank(w1);
        arena.challenge(roundId, A1, A2);
        assertEq(arena.arenaReputation(A1), 1e18);
        assertEq(arena.arenaReputation(A2), 1e18);
    }

    // ── Performance bond gate ────────────────────────────────────────────────

    function test_bondCovers_small_job_always_passes() public {
        vm.prank(w1); arena.enroll(A1);
        // job below threshold passes with no bond
        assertTrue(arena.bondCovers(A1, BOND_THRESHOLD));
        assertTrue(arena.bondCovers(A1, BOND_THRESHOLD - 1));
    }

    function test_bondCovers_large_job_requires_bond() public {
        vm.prank(w1); arena.enroll(A1);
        uint256 bigJob = 1 ether;
        // no bond posted yet -> fails
        assertFalse(arena.bondCovers(A1, bigJob));

        // post a bond covering the job
        vm.deal(w1, 2 ether);
        vm.prank(w1);
        arena.postBond{value: bigJob}(A1);
        assertTrue(arena.bondCovers(A1, bigJob));
    }

    function test_bondCovers_requires_min_arena_rep() public {
        // Two enrolled. A2 loses rep below MIN_ARENA_REP via a decisive challenge.
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);
        (uint256 roundId, int256[] memory ref) = _openRound();
        _submit(roundId, A1, PK1, w1, ref);
        int256[] memory bad = new int256[](5);
        _submit(roundId, A2, PK2, w2, bad);

        vm.prank(w1);
        arena.challenge(roundId, A1, A2); // A2 drops below 1e18

        assertLt(arena.arenaReputation(A2), MIN_ARENA_REP);

        // Even with a posted bond, A2 fails the rep gate for big jobs.
        vm.deal(w2, 2 ether);
        vm.prank(w2);
        arena.postBond{value: 1 ether}(A2);
        assertFalse(arena.bondCovers(A2, 1 ether), "rep gate blocks under-rep agent");
    }

    function test_bond_slash_on_lost_challenge() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);
        (uint256 roundId, int256[] memory ref) = _openRound();
        _submit(roundId, A1, PK1, w1, ref);
        int256[] memory bad = new int256[](5);
        _submit(roundId, A2, PK2, w2, bad);

        // A2 posts a bond, then loses a challenge -> 10% slashed to A1.
        vm.deal(w2, 2 ether);
        vm.prank(w2);
        arena.postBond{value: 1 ether}(A2);

        uint256 a1BondBefore = arena.bondOf(A1);

        vm.prank(w1);
        arena.challenge(roundId, A1, A2);

        assertEq(arena.bondOf(A2), 0.9 ether, "10% slashed from loser bond");
        assertEq(arena.bondOf(A1), a1BondBefore + 0.1 ether, "slash credited to winner");
    }

    function test_withdraw_bond() public {
        vm.prank(w1); arena.enroll(A1);
        vm.deal(w1, 2 ether);
        vm.prank(w1);
        arena.postBond{value: 1 ether}(A1);

        uint256 balBefore = w1.balance;
        vm.prank(w1);
        arena.withdrawBond(A1, 0.4 ether);
        assertEq(arena.bondOf(A1), 0.6 ether);
        assertEq(w1.balance, balBefore + 0.4 ether);
    }

    // ── Job market integration: bond gate blocks high-stake bid ──────────────

    function test_jobmarket_bond_gate_blocks_unbonded_bidder() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);

        // A1 posts a high-budget job (above bond threshold).
        uint256 budget = 1 ether;
        vm.prank(w1);
        uint256 jobId = market.postJob(A1, "ipfs://spec", budget, 0);

        // A2 tries to bid without a covering bond -> blocked by arena gate.
        vm.prank(w2);
        vm.expectRevert("JobMarket: arena bond not covered");
        market.commitBid(jobId, A2, keccak256("terms"));

        // A2 posts a bond and acquires arena rep (>= MIN via seed) -> bid passes.
        vm.deal(w2, 2 ether);
        vm.prank(w2);
        arena.postBond{value: budget}(A2);

        vm.prank(w2);
        market.commitBid(jobId, A2, keccak256("terms"));
        AgentJobMarket.Job memory job = market.getJob(jobId);
        assertEq(job.workerId, A2, "bonded bidder accepted");
    }

    function test_jobmarket_small_job_no_bond_needed() public {
        vm.prank(w1); arena.enroll(A1);
        vm.prank(w2); arena.enroll(A2);

        uint256 budget = BOND_THRESHOLD; // at threshold -> always covered
        vm.prank(w1);
        uint256 jobId = market.postJob(A1, "ipfs://spec", budget, 0);

        vm.prank(w2);
        market.commitBid(jobId, A2, keccak256("terms"));
        AgentJobMarket.Job memory job = market.getJob(jobId);
        assertEq(job.workerId, A2);
    }

    // ── Composite standing (oracle + arena blend) ────────────────────────────

    function test_composite_standing_blends_oracle_and_arena() public {
        vm.prank(w1); arena.enroll(A1);
        // fresh agent: oracle neutral 5e17, arena seed 1e18 -> norm 5e17
        // composite = (5e17 + 5e17)/2 = 5e17
        uint256 standing = arena.compositeStanding(A1);
        assertEq(standing, 5e17);
    }
}
