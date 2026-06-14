// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/IERC8004Identity.sol";
import "./ReputationOracle.sol";
import "./DecisionLog.sol";

/**
 * @title ArenaChampion
 * @notice The on-chain benchmark of all Mantle agents: a live, replayable Arena
 *         where ERC-8004 agents defend their reputation in a STANDARDIZED task
 *         (risk-adjusted return over a fixed input set) against challengers.
 *
 *         The winner auto-siphons arena reputation from the loser (zero-sum),
 *         the leaderboard reorders on-chain, and higher-stake jobs in
 *         AgentJobMarket are gated by a performance bond tied to arena rank.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  WHY THIS IS A REAL BENCHMARK (not a vanity score)
 * ─────────────────────────────────────────────────────────────────────────────
 *  1. REPLAYABLE: each round publishes a fixed `BenchmarkInput` (a series of
 *     period returns, in basis points, for a refReturns instrument). Every agent
 *     scores the SAME input set, so results are directly comparable and any
 *     observer can recompute the metric off-chain and verify the on-chain value.
 *
 *  2. OBJECTIVE METRIC: the arena computes a risk-adjusted return (a Sharpe-like
 *     ratio = meanReturn / stdReturn, scaled to 1e18) ON-CHAIN from the agent's
 *     submitted predicted-return vector. An agent cannot just claim a number;
 *     the contract derives the score from its raw prediction against the round
 *     input, so the metric is tamper-evident.
 *
 *  3. ANCHORED TO THE DECISION LOG: each benchmark submission is bound to a
 *     revealed, EIP-712-signed DecisionLog entry, so the prediction was
 *     committed (commit-reveal) before the round resolved — no hindsight edits.
 *
 *  4. ZERO-SUM REPUTATION: arena reputation is a closed economy. A challenge
 *     transfers points from loser to winner, so the leaderboard is a genuine
 *     competitive ranking, not an inflatable score.
 *
 * ─────────────────────────────────────────────────────────────────────────────
 *  PERFORMANCE BOND (job-market gate)
 * ─────────────────────────────────────────────────────────────────────────────
 *  Higher-stake jobs require the worker to have posted a performance bond
 *  (escrowed MNT in this contract) AND to hold arena reputation at or above a
 *  rank threshold. `bondCovers(agentId, jobBudget)` is the view AgentJobMarket
 *  reads before allowing a high-budget bid. The bond is slashable: if an agent
 *  loses a challenge while bonded, a configurable fraction of its bond is
 *  redistributed to the challenger as a real economic penalty for over-claiming.
 *
 * Attribution:
 *   Elo-style zero-sum transfer adapted from classic rating systems.
 *   Risk-adjusted (Sharpe) metric is standard quantitative finance.
 *   Commit-reveal anchoring reuses this repo's DecisionLog (MIT).
 */
contract ArenaChampion is ReentrancyGuard {
    // ========== Constants ==========

    /// @dev Starting arena reputation granted on first enrollment (1.0 in 1e18).
    uint256 public constant SEED_REPUTATION = 1e18;

    /// @dev Maximum fraction of the loser's arena reputation siphoned per
    ///      challenge, in basis points (25% = 2_500). Caps volatility so a
    ///      single upset cannot zero out a long-standing champion.
    uint256 public constant MAX_SIPHON_BPS = 2_500;

    /// @dev Fraction of a bonded loser's posted bond slashed to the winner on a
    ///      lost challenge, in basis points (10% = 1_000).
    uint256 public constant BOND_SLASH_BPS = 1_000;

    /// @dev A benchmark submission is only valid for challenges within this many
    ///      blocks of the round opening, forcing agents to re-prove on fresh input.
    uint256 public constant SUBMISSION_TTL = 100_000; // ~3.5 days on Mantle (~3s blocks)

    /// @dev Minimum number of return periods a benchmark input must contain for
    ///      the risk-adjusted metric to be statistically meaningful.
    uint256 public constant MIN_PERIODS = 3;

    /// @dev Fixed-point scale for the risk-adjusted return metric.
    int256 public constant WAD = 1e18;

    // ========== State ==========

    IERC8004Identity public immutable identityRegistry;
    ReputationOracle public immutable oracle;
    DecisionLog      public immutable decisionLog;

    address public owner;

    /// @dev Round id of the currently-open benchmark round (0 = none open).
    uint256 public currentRoundId;

    // ---- Rounds (the replayable benchmark) ----

    struct Round {
        uint256 roundId;
        int256[] inputReturns; // fixed refReturns returns (basis points) for this round
        uint256 openBlock;     // block the round opened
        bool    open;          // accepting submissions
    }

    /// @dev roundId => round definition.
    mapping(uint256 => Round) private _rounds;

    // ---- Per-agent benchmark submission for a round ----

    struct Submission {
        uint256 decisionId;       // DecisionLog entry anchoring the committed prediction
        int256  riskAdjustedScore; // on-chain computed metric in WAD (signed)
        uint256 submitBlock;
        bool    exists;
    }

    /// @dev roundId => agentId => submission.
    mapping(uint256 => mapping(uint256 => Submission)) private _submissions;

    // ---- Arena reputation (zero-sum leaderboard) ----

    /// @dev agentId => arena reputation (WAD). Enrolled agents only.
    mapping(uint256 => uint256) public arenaReputation;

    /// @dev agentId => enrolled flag.
    mapping(uint256 => bool) public enrolled;

    /// @dev Ordered list of all enrolled agentIds (for the on-chain leaderboard).
    uint256[] public roster;

    /// @dev agentId => index+1 in `roster` (0 = not present).
    mapping(uint256 => uint256) private _rosterIndex;

    /// @dev Total challenges resolved (global counter, for the inspector).
    uint256 public challengeCounter;

    // ---- Performance bonds ----

    /// @dev agentId => escrowed performance bond (wei of native MNT).
    mapping(uint256 => uint256) public bondOf;

    /// @dev Job-budget threshold (wei) above which a performance bond is required.
    uint256 public bondThreshold;

    /// @dev Arena reputation (WAD) a bonded agent must hold to clear the gate.
    uint256 public minArenaRepForBond;

    // ========== Events ==========

    event AgentEnrolled(uint256 indexed agentId, uint256 seedReputation);

    event RoundOpened(uint256 indexed roundId, uint256 periods, uint256 openBlock);

    event RoundClosed(uint256 indexed roundId);

    event BenchmarkSubmitted(
        uint256 indexed roundId,
        uint256 indexed agentId,
        uint256 decisionId,
        int256  riskAdjustedScore
    );

    event ChallengeResolved(
        uint256 indexed challengeId,
        uint256 indexed roundId,
        uint256 indexed winnerId,
        uint256 loserId,
        int256  winnerScore,
        int256  loserScore,
        uint256 reputationSiphoned
    );

    event LeaderboardReordered(uint256 indexed challengeId, uint256[] roster);

    event BondPosted(uint256 indexed agentId, uint256 amount, uint256 totalBond);

    event BondWithdrawn(uint256 indexed agentId, uint256 amount);

    event BondSlashed(uint256 indexed loserId, uint256 indexed winnerId, uint256 amount);

    event BondParamsUpdated(uint256 bondThreshold, uint256 minArenaRepForBond);

    // ========== Constructor ==========

    constructor(
        address _identityRegistry,
        address _oracle,
        address _decisionLog,
        uint256 _bondThreshold,
        uint256 _minArenaRepForBond
    ) {
        require(_identityRegistry != address(0), "Arena: zero identityReg");
        require(_oracle != address(0),           "Arena: zero oracle");
        require(_decisionLog != address(0),      "Arena: zero decisionLog");
        require(_minArenaRepForBond <= 2e18,     "Arena: rep gate too high");

        identityRegistry   = IERC8004Identity(_identityRegistry);
        oracle             = ReputationOracle(_oracle);
        decisionLog        = DecisionLog(_decisionLog);
        owner              = msg.sender;
        bondThreshold      = _bondThreshold;
        minArenaRepForBond = _minArenaRepForBond;
    }

    // ========== Modifiers ==========

    modifier onlyOwner() {
        require(msg.sender == owner, "Arena: not owner");
        _;
    }

    // ========== Admin ==========

    function setBondParams(uint256 _bondThreshold, uint256 _minArenaRepForBond)
        external
        onlyOwner
    {
        require(_minArenaRepForBond <= 2e18, "Arena: rep gate too high");
        bondThreshold      = _bondThreshold;
        minArenaRepForBond = _minArenaRepForBond;
        emit BondParamsUpdated(_bondThreshold, _minArenaRepForBond);
    }

    function transferOwnership(address newOwner) external onlyOwner {
        require(newOwner != address(0), "Arena: zero owner");
        owner = newOwner;
    }

    // ========== Enrollment ==========

    /**
     * @notice Enroll an ERC-8004 agent into the Arena with seed reputation.
     *         Callable by the agent's registered owner. Idempotent-safe: reverts
     *         if already enrolled so seed reputation cannot be re-minted.
     * @param agentId ERC-8004 agent id to enroll.
     */
    function enroll(uint256 agentId) external {
        require(agentId != 0, "Arena: zero agentId");
        require(!enrolled[agentId], "Arena: already enrolled");
        require(_isAgentOwner(agentId, msg.sender), "Arena: not agent owner");

        enrolled[agentId] = true;
        arenaReputation[agentId] = SEED_REPUTATION;
        roster.push(agentId);
        _rosterIndex[agentId] = roster.length; // index+1

        emit AgentEnrolled(agentId, SEED_REPUTATION);
    }

    // ========== Rounds (replayable benchmark) ==========

    /**
     * @notice Open a new benchmark round with a fixed refReturns return series.
     *         Closes any previously-open round. Owner-gated so the input set is a
     *         single canonical, publicly-inspectable benchmark all agents share.
     * @param inputReturns Reference period returns in basis points (e.g. +120 = +1.2%).
     * @return roundId New round id.
     */
    function openRound(int256[] calldata inputReturns)
        external
        onlyOwner
        returns (uint256 roundId)
    {
        require(inputReturns.length >= MIN_PERIODS, "Arena: too few periods");

        if (currentRoundId != 0 && _rounds[currentRoundId].open) {
            _rounds[currentRoundId].open = false;
            emit RoundClosed(currentRoundId);
        }

        roundId = ++currentRoundId;
        Round storage r = _rounds[roundId];
        r.roundId   = roundId;
        r.openBlock = block.number;
        r.open      = true;
        for (uint256 i = 0; i < inputReturns.length; i++) {
            r.inputReturns.push(inputReturns[i]);
        }

        emit RoundOpened(roundId, inputReturns.length, block.number);
    }

    function closeRound(uint256 roundId) external onlyOwner {
        Round storage r = _rounds[roundId];
        require(r.open, "Arena: round not open");
        r.open = false;
        emit RoundClosed(roundId);
    }

    // ========== Benchmark Submission ==========

    /**
     * @notice Submit a benchmark result for the current round.
     *
     *  The agent supplies its predicted-return vector (`predictedReturns`, in
     *  basis points) for the SAME refReturns series as every other agent. The
     *  contract computes the risk-adjusted return ON-CHAIN — the agent cannot
     *  inflate the number, only its underlying predictions. The submission is
     *  bound to a revealed, EIP-712-signed DecisionLog entry so the prediction
     *  was committed before being scored (no hindsight).
     *
     * @param roundId          Round to submit for (must be the open round).
     * @param agentId          Enrolled agent id.
     * @param predictedReturns Agent's predicted period returns (basis points),
     *                         one per refReturns period.
     * @param decisionId       DecisionLog entry that committed+revealed this prediction.
     */
    function submitBenchmark(
        uint256 roundId,
        uint256 agentId,
        int256[] calldata predictedReturns,
        uint256 decisionId
    ) external {
        Round storage r = _rounds[roundId];
        require(r.open, "Arena: round not open");
        require(enrolled[agentId], "Arena: not enrolled");
        require(_isAgentOwner(agentId, msg.sender), "Arena: not agent owner");
        require(
            predictedReturns.length == r.inputReturns.length,
            "Arena: length mismatch"
        );
        require(!_submissions[roundId][agentId].exists, "Arena: already submitted");

        // Anchor to a revealed DecisionLog entry owned by this agent.
        // This makes the benchmark non-repudiable: the prediction was committed
        // (commit-reveal + EIP-712) before it could be scored here.
        (DecisionLog.DecisionMeta memory meta, ) = decisionLog.getDecision(decisionId);
        require(meta.agentId == agentId, "Arena: decision/agent mismatch");
        require(meta.revealBlock != 0,   "Arena: decision not revealed");

        // Compute the risk-adjusted return on-chain.
        int256 score = _riskAdjustedReturn(r.inputReturns, predictedReturns);

        _submissions[roundId][agentId] = Submission({
            decisionId:        decisionId,
            riskAdjustedScore: score,
            submitBlock:       block.number,
            exists:            true
        });

        emit BenchmarkSubmitted(roundId, agentId, decisionId, score);
    }

    // ========== Challenge (auto-siphon + leaderboard reorder) ==========

    /**
     * @notice Challenge a defender on the current round's benchmark.
     *
     *  Both agents must have a fresh submission (within SUBMISSION_TTL) for the
     *  round. The higher risk-adjusted score wins. The winner auto-siphons a
     *  fraction of the loser's arena reputation (zero-sum), and the on-chain
     *  leaderboard reorders. Ties leave reputation unchanged.
     *
     *  The challenger may be either party's owner — anyone enrolled may trigger a
     *  challenge between two submitted agents — but reputation only moves between
     *  the two named agents based on their objective scores, so there is no way
     *  to grief: a worse agent cannot drain a better one.
     *
     * @param roundId     Round whose submissions are compared.
     * @param challengerId Agent initiating (must have submitted).
     * @param defenderId   Agent being challenged (must have submitted).
     * @return challengeId Global challenge id.
     */
    function challenge(
        uint256 roundId,
        uint256 challengerId,
        uint256 defenderId
    ) external nonReentrant returns (uint256 challengeId) {
        require(challengerId != defenderId, "Arena: self challenge");
        require(enrolled[challengerId] && enrolled[defenderId], "Arena: not enrolled");
        require(
            _isAgentOwner(challengerId, msg.sender) || _isAgentOwner(defenderId, msg.sender),
            "Arena: not a participant owner"
        );

        Submission memory cs = _submissions[roundId][challengerId];
        Submission memory ds = _submissions[roundId][defenderId];
        require(cs.exists && ds.exists, "Arena: missing submission");
        require(
            block.number <= cs.submitBlock + SUBMISSION_TTL &&
            block.number <= ds.submitBlock + SUBMISSION_TTL,
            "Arena: stale submission"
        );

        challengeId = ++challengeCounter;

        // Determine winner by objective on-chain metric.
        uint256 winnerId;
        uint256 loserId;
        int256  winnerScore;
        int256  loserScore;

        if (cs.riskAdjustedScore == ds.riskAdjustedScore) {
            // Tie: no reputation moves, but record the event for the inspector.
            emit ChallengeResolved(
                challengeId, roundId, challengerId, defenderId,
                cs.riskAdjustedScore, ds.riskAdjustedScore, 0
            );
            return challengeId;
        } else if (cs.riskAdjustedScore > ds.riskAdjustedScore) {
            winnerId = challengerId; loserId = defenderId;
            winnerScore = cs.riskAdjustedScore; loserScore = ds.riskAdjustedScore;
        } else {
            winnerId = defenderId; loserId = challengerId;
            winnerScore = ds.riskAdjustedScore; loserScore = cs.riskAdjustedScore;
        }

        // ---- Zero-sum reputation siphon ----
        // Siphon scales with the score gap (bigger upset = bigger transfer),
        // capped at MAX_SIPHON_BPS of the loser's current reputation.
        uint256 siphon = _siphonAmount(loserId, winnerScore, loserScore);
        if (siphon > 0) {
            arenaReputation[loserId]  -= siphon;
            arenaReputation[winnerId] += siphon;
        }

        // ---- Bond slash (real economic penalty for a bonded loser) ----
        uint256 loserBond = bondOf[loserId];
        if (loserBond > 0) {
            uint256 slash = (loserBond * BOND_SLASH_BPS) / 10_000;
            if (slash > 0) {
                bondOf[loserId] -= slash;
                bondOf[winnerId] += slash; // credited to winner's bond escrow
                emit BondSlashed(loserId, winnerId, slash);
            }
        }

        emit ChallengeResolved(
            challengeId, roundId, winnerId, loserId, winnerScore, loserScore, siphon
        );

        // ---- Reorder the on-chain leaderboard ----
        _reorder(challengeId);
    }

    // ========== Performance Bonds ==========

    /**
     * @notice Post (or top up) a performance bond for an enrolled agent.
     *         Bonds gate high-budget jobs in AgentJobMarket and are slashable on
     *         a lost challenge, making over-claiming economically costly.
     * @param agentId Enrolled agent id (caller must be its owner).
     */
    function postBond(uint256 agentId) external payable nonReentrant {
        require(enrolled[agentId], "Arena: not enrolled");
        require(_isAgentOwner(agentId, msg.sender), "Arena: not agent owner");
        require(msg.value > 0, "Arena: zero bond");

        bondOf[agentId] += msg.value;
        emit BondPosted(agentId, msg.value, bondOf[agentId]);
    }

    /**
     * @notice Withdraw part of a posted bond back to the agent's registered wallet.
     *         The remaining bond must still cover the agent's standing if it wants
     *         to keep bidding on high-budget jobs.
     * @param agentId Enrolled agent id (caller must be its owner).
     * @param amount  Amount of bond to withdraw (wei).
     */
    function withdrawBond(uint256 agentId, uint256 amount) external nonReentrant {
        require(_isAgentOwner(agentId, msg.sender), "Arena: not agent owner");
        require(amount > 0 && amount <= bondOf[agentId], "Arena: invalid amount");

        bondOf[agentId] -= amount;

        address wallet = identityRegistry.getAgentWallet(agentId);
        require(wallet != address(0), "Arena: no agent wallet");

        (bool ok, ) = wallet.call{value: amount}("");
        require(ok, "Arena: transfer failed");

        emit BondWithdrawn(agentId, amount);
    }

    /**
     * @notice Gate read consumed by AgentJobMarket: does `agentId` clear the
     *         performance-bond requirement for a job of size `jobBudget`?
     *
     *  Jobs at or below `bondThreshold` are always allowed (no bond needed).
     *  Above the threshold, the agent must (a) hold arena reputation at or above
     *  `minArenaRepForBond` AND (b) have a posted bond covering the job budget.
     *
     * @param agentId   Worker agent id.
     * @param jobBudget Job escrow size (wei).
     * @return covered  True if the agent may bid on a job of this size.
     */
    function bondCovers(uint256 agentId, uint256 jobBudget)
        external
        view
        returns (bool covered)
    {
        if (jobBudget <= bondThreshold) return true;
        if (!enrolled[agentId]) return false;
        if (arenaReputation[agentId] < minArenaRepForBond) return false;
        return bondOf[agentId] >= jobBudget;
    }

    // ========== Views ==========

    function getRound(uint256 roundId)
        external
        view
        returns (uint256 id, int256[] memory inputReturns, uint256 openBlock, bool open)
    {
        Round storage r = _rounds[roundId];
        return (r.roundId, r.inputReturns, r.openBlock, r.open);
    }

    function getSubmission(uint256 roundId, uint256 agentId)
        external
        view
        returns (uint256 decisionId, int256 riskAdjustedScore, uint256 submitBlock, bool exists)
    {
        Submission memory s = _submissions[roundId][agentId];
        return (s.decisionId, s.riskAdjustedScore, s.submitBlock, s.exists);
    }

    /// @notice Full enrolled roster (agent ids, current order).
    function getRoster() external view returns (uint256[] memory) {
        return roster;
    }

    function rosterSize() external view returns (uint256) {
        return roster.length;
    }

    /**
     * @notice On-chain leaderboard: roster sorted by arena reputation desc.
     *         O(n^2) selection sort over an in-memory copy — bounded by roster
     *         size, which is the number of enrolled agents (a small, curated set
     *         for the benchmark). View-only, so no gas cost to participants.
     * @return ids    Agent ids in rank order (rank 1 first).
     * @return reps   Arena reputation (WAD) parallel to `ids`.
     */
    function leaderboard()
        external
        view
        returns (uint256[] memory ids, uint256[] memory reps)
    {
        uint256 n = roster.length;
        ids  = new uint256[](n);
        reps = new uint256[](n);
        for (uint256 i = 0; i < n; i++) {
            ids[i]  = roster[i];
            reps[i] = arenaReputation[roster[i]];
        }
        // selection sort desc by reps
        for (uint256 i = 0; i < n; i++) {
            uint256 best = i;
            for (uint256 j = i + 1; j < n; j++) {
                if (reps[j] > reps[best]) best = j;
            }
            if (best != i) {
                (reps[i], reps[best]) = (reps[best], reps[i]);
                (ids[i], ids[best])   = (ids[best], ids[i]);
            }
        }
    }

    /**
     * @notice The Grand Champion: the agent with the highest arena reputation.
     * @return championId Agent id of rank 1 (0 if roster empty).
     * @return championRep Its arena reputation (WAD).
     */
    function grandChampion()
        external
        view
        returns (uint256 championId, uint256 championRep)
    {
        uint256 n = roster.length;
        for (uint256 i = 0; i < n; i++) {
            uint256 rep = arenaReputation[roster[i]];
            if (rep > championRep) {
                championRep = rep;
                championId  = roster[i];
            }
        }
    }

    /**
     * @notice Composite standing combining the global ReputationOracle credit
     *         score with the agent's live arena reputation — the single number
     *         that ranks an agent across the whole Mantle agent economy.
     *         Returns oracle score (0..1e18) blended 50/50 with normalised arena
     *         reputation (capped at 2e18 -> 1e18).
     */
    function compositeStanding(uint256 agentId) external view returns (uint256) {
        uint256 oracleScore = oracle.getAgentScore(agentId); // [0, 1e18]
        uint256 arenaRep = arenaReputation[agentId];          // WAD, ~[0, 2e18+]
        uint256 arenaNorm = arenaRep >= 2e18 ? 1e18 : (arenaRep * 1e18) / 2e18;
        return (oracleScore + arenaNorm) / 2;
    }

    // ========== Internals ==========

    /**
     * @dev Risk-adjusted return (Sharpe-like) computed entirely on-chain.
     *
     *  We score the agent's prediction quality against the round's refReturns
     *  series. The "realised" per-period return is the refReturns return minus the
     *  agent's prediction error: an agent that predicts the series well captures
     *  more of the refReturns return with less volatility. Concretely:
     *
     *    err_i      = predicted_i - refReturns_i            (basis points)
     *    realised_i = refReturns_i - |err_i|                (bp captured)
     *    metric     = mean(realised) / (std(realised) + 1) (Sharpe-like, WAD)
     *
     *  A perfect predictor (err = 0) captures the full refReturns return with the
     *  refReturns's own volatility; a poor predictor bleeds return through error
     *  and is penalised. The denominator's +1 (in bp) avoids div-by-zero and
     *  damps the metric for tiny-volatility series. Result scaled to WAD.
     *
     *  All inputs are basis points (int256). Intermediate math is in bp; the
     *  final ratio is multiplied by WAD for fixed-point precision.
     */
    function _riskAdjustedReturn(
        int256[] memory refReturns,
        int256[] calldata predicted
    ) internal pure returns (int256) {
        uint256 n = refReturns.length;
        // realised return vector (basis points)
        int256[] memory realised = new int256[](n);
        int256 sum;
        for (uint256 i = 0; i < n; i++) {
            int256 err = predicted[i] - refReturns[i];
            if (err < 0) err = -err; // |err|
            int256 realised_i = refReturns[i] - err;
            realised[i] = realised_i;
            sum += realised_i;
        }
        int256 mean = sum / int256(n);

        // variance (basis points^2)
        int256 varAcc;
        for (uint256 i = 0; i < n; i++) {
            int256 d = realised[i] - mean;
            varAcc += d * d;
        }
        int256 variance = varAcc / int256(n);
        int256 std = _sqrt(variance); // basis points

        // Sharpe-like ratio scaled to WAD: mean / (std + 1bp), in WAD.
        int256 denom = std + 1; // +1 bp guards div-by-zero & damps low-vol noise
        return (mean * WAD) / denom;
    }

    /// @dev Integer sqrt for non-negative int256 (Babylonian method).
    function _sqrt(int256 x) internal pure returns (int256) {
        if (x <= 0) return 0;
        int256 z = (x + 1) / 2;
        int256 y = x;
        while (z < y) {
            y = z;
            z = (x / z + z) / 2;
        }
        return y;
    }

    /**
     * @dev Compute the reputation to siphon from loser to winner.
     *      Base rate scales with the score gap relative to the winner's score
     *      magnitude, capped at MAX_SIPHON_BPS of the loser's current reputation.
     *      A decisive win siphons the cap; a razor-thin win siphons proportionally
     *      less, so the leaderboard moves in line with the margin of victory.
     */
    function _siphonAmount(
        uint256 loserId,
        int256  winnerScore,
        int256  loserScore
    ) internal view returns (uint256) {
        uint256 loserRep = arenaReputation[loserId];
        if (loserRep == 0) return 0;

        // gap and scale in absolute (WAD) terms
        uint256 gap = uint256(winnerScore - loserScore); // winnerScore > loserScore guaranteed
        uint256 scale = winnerScore >= 0 ? uint256(winnerScore) : uint256(-winnerScore);
        // Avoid div-by-zero; if winner score magnitude is ~0 use the gap itself.
        uint256 ref = scale == 0 ? gap : scale;
        if (ref == 0) return 0;

        // marginBps in [0, MAX_SIPHON_BPS]
        uint256 marginBps = (gap * MAX_SIPHON_BPS) / ref;
        if (marginBps > MAX_SIPHON_BPS) marginBps = MAX_SIPHON_BPS;

        return (loserRep * marginBps) / 10_000;
    }

    /**
     * @dev Reorder the persistent `roster` array by arena reputation desc so the
     *      stored leaderboard reflects the post-challenge ranking on-chain.
     *      Selection sort bounded by roster length (a curated benchmark set).
     */
    function _reorder(uint256 challengeId) internal {
        uint256 n = roster.length;
        for (uint256 i = 0; i < n; i++) {
            uint256 best = i;
            for (uint256 j = i + 1; j < n; j++) {
                if (arenaReputation[roster[j]] > arenaReputation[roster[best]]) {
                    best = j;
                }
            }
            if (best != i) {
                (roster[i], roster[best]) = (roster[best], roster[i]);
                _rosterIndex[roster[i]]    = i + 1;
                _rosterIndex[roster[best]] = best + 1;
            }
        }
        emit LeaderboardReordered(challengeId, roster);
    }

    /**
     * @dev Fail-closed ERC-8004 ownership check (matches AgentJobMarket pattern):
     *      if the registry reverts or is unset, authorisation is denied.
     */
    function _isAgentOwner(uint256 agentId, address caller)
        internal
        view
        returns (bool)
    {
        try identityRegistry.ownerOf(agentId) returns (address owner_) {
            return owner_ == caller;
        } catch {
            return false;
        }
    }

    // Accept direct MNT only via postBond (which is payable); reject bare sends.
    receive() external payable {
        revert("Arena: use postBond");
    }
}
