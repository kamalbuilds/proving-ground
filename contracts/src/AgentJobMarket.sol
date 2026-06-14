// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/ReentrancyGuard.sol";
import "./interfaces/IERC8004Identity.sol";
import "./interfaces/IArenaBond.sol";
import "./ReputationOracle.sol";
import "./DecisionLog.sol";

/**
 * @title AgentJobMarket
 * @notice ACP-compatible (Virtuals Protocol) agent job market with on-chain escrow.
 *
 * Full loop: Request → Negotiate (off-chain XMTP, terms hash committed) →
 *            Transaction (fund escrow) → Evaluate (score + release/refund).
 *
 * Reputation gating: only agents whose oracle score >= job.minScore may bid.
 * Budget scaling: escrow cap scales with bidder reputation (absorbed from
 *                 anet BudgetManager.getPaymentLimit pattern).
 *
 * Every critical state transition is emitted as an event so the Decision Inspector
 * can reconstruct the full job lifecycle off-chain.
 *
 * Attribution:
 *   ACP loop structure absorbed from Virtuals Protocol ACP whitepaper.
 *   Budget-scaling pattern absorbed from murrlincoln/anet
 *   src/core/payments/budget.ts (MIT).
 */
contract AgentJobMarket is ReentrancyGuard {
    // ========== Constants ==========

    uint8 public constant MAX_SCORE_DECIMALS = 18;
    uint256 public constant DISPUTE_WINDOW = 50; // blocks after delivery to raise dispute

    /// @dev Blocks a poster must wait after funding before reclaiming an Active
    ///      (undelivered) escrow. Prevents a poster from front-running deliver()
    ///      and instantly draining the escrow. Disputed jobs refund immediately.
    uint256 public constant REFUND_DELAY = 7200; // ~6h on Mantle (~3s blocks)

    // ========== Enums ==========

    enum JobStatus {
        Open,        // posted, accepting bids
        Negotiating, // terms hash committed, awaiting escrow funding
        Active,      // escrow funded, work in progress
        Delivered,   // worker marked delivered, evaluator window open
        Complete,    // escrow released to worker
        Disputed,    // evaluator raised dispute
        Refunded     // escrow returned to poster
    }

    // ========== Structs ==========

    struct Job {
        uint256 posterId;      // ERC-8004 agentId of the poster
        uint256 workerId;      // ERC-8004 agentId of the winning bidder (0 = none yet)
        string  specURI;       // IPFS/HTTPS URI with full task specification
        uint256 budget;        // Maximum escrow in native MNT (wei)
        uint256 minScore;      // Minimum oracle score to bid [0, 1e18]
        bytes32 termsHash;     // keccak256 of negotiated terms (committed after negotiation)
        uint256 escrowed;      // Actual amount held in escrow
        uint256 fundedBlock;   // Block at which poster funded escrow (refund timeout anchor)
        uint256 deliveryBlock; // Block at which worker called deliver()
        JobStatus status;
    }

    // ========== State ==========

    IERC8004Identity public immutable identityRegistry;
    ReputationOracle public immutable oracle;
    DecisionLog      public immutable decisionLog;

    /// @dev ArenaChampion performance-bond gate. When set (non-zero), bids on
    ///      jobs whose budget exceeds the arena bond threshold require the bidder
    ///      to clear `arena.bondCovers(bidderId, budget)`. Unset (address(0))
    ///      preserves the pre-arena behaviour (reputation gate only).
    IArenaBond public arena;

    uint256 public jobCounter;

    mapping(uint256 => Job) public jobs;

    /// @dev Authorised evaluators (in addition to the job poster).
    mapping(address => bool) public isEvaluator;

    address public owner;

    // ========== Events ==========

    event JobPosted(
        uint256 indexed jobId,
        uint256 indexed posterId,
        uint256 budget,
        uint256 minScore,
        string  specURI
    );

    event BidCommitted(
        uint256 indexed jobId,
        uint256 indexed bidderId,
        bytes32 termsHash
    );

    event EscrowFunded(
        uint256 indexed jobId,
        uint256 amount
    );

    event WorkDelivered(
        uint256 indexed jobId,
        uint256 indexed workerId,
        bytes32 deliveryRef
    );

    event JobCompleted(
        uint256 indexed jobId,
        uint256 workerPayout
    );

    event JobDisputed(
        uint256 indexed jobId,
        address indexed evaluator
    );

    event JobRefunded(
        uint256 indexed jobId,
        uint256 posterRefund
    );

    event EvaluatorUpdated(address indexed evaluator, bool allowed);

    event ArenaUpdated(address indexed arena);

    event BondGatePassed(uint256 indexed jobId, uint256 indexed bidderId, uint256 budget);

    event ScoringSkipped(
        uint256 indexed jobId,
        uint256 indexed decisionId,
        bytes   reason
    );

    // ========== Constructor ==========

    constructor(
        address _identityRegistry,
        address _oracle,
        address _decisionLog
    ) {
        require(_identityRegistry != address(0), "JobMarket: zero identityReg");
        require(_oracle != address(0),           "JobMarket: zero oracle");
        require(_decisionLog != address(0),      "JobMarket: zero decisionLog");

        identityRegistry = IERC8004Identity(_identityRegistry);
        oracle           = ReputationOracle(_oracle);
        decisionLog      = DecisionLog(_decisionLog);
        owner            = msg.sender;
        isEvaluator[msg.sender] = true;
    }

    // ========== Admin ==========

    function setEvaluator(address evaluator, bool allowed) external {
        require(msg.sender == owner, "JobMarket: not owner");
        isEvaluator[evaluator] = allowed;
        emit EvaluatorUpdated(evaluator, allowed);
    }

    /**
     * @notice Bind the ArenaChampion contract whose performance-bond gate guards
     *         high-stake jobs. Owner-gated. Set to address(0) to disable the gate.
     */
    function setArena(address arena_) external {
        require(msg.sender == owner, "JobMarket: not owner");
        arena = IArenaBond(arena_);
        emit ArenaUpdated(arena_);
    }

    // ========== ACP Loop ==========

    /**
     * @notice Request — post a job with a budget and minimum reputation gate.
     * @param posterId  Caller's ERC-8004 agent id.
     * @param specURI   IPFS/HTTPS task specification URI.
     * @param budget    Max MNT escrow (wei). Declared here; the actual escrow is
     *                  sent later via fund(), so postJob is non-payable.
     * @param minScore  Minimum oracle score for bidders [0, 1e18].
     * @return jobId    Monotonically-increasing job id.
     */
    function postJob(
        uint256 posterId,
        string  calldata specURI,
        uint256 budget,
        uint256 minScore
    ) external nonReentrant returns (uint256 jobId) {
        require(posterId != 0, "JobMarket: zero posterId");
        require(bytes(specURI).length > 0, "JobMarket: empty specURI");
        require(budget > 0, "JobMarket: zero budget");
        require(minScore <= 1e18, "JobMarket: minScore > 1e18");
        require(_isAgentOwner(posterId, msg.sender), "JobMarket: not agent owner");

        jobId = ++jobCounter;
        jobs[jobId] = Job({
            posterId:      posterId,
            workerId:      0,
            specURI:       specURI,
            budget:        budget,
            minScore:      minScore,
            termsHash:     bytes32(0),
            escrowed:      0,
            fundedBlock:   0,
            deliveryBlock: 0,
            status:        JobStatus.Open
        });

        emit JobPosted(jobId, posterId, budget, minScore, specURI);
    }

    /**
     * @notice Negotiation — winning bidder commits agreed terms hash on-chain.
     *
     * The negotiation itself happens off-chain over XMTP; both parties agree
     * on a terms document (specURI extension).  The winner commits its hash here
     * so the on-chain record is bound to the off-chain negotiation.
     *
     * Reputation gate is enforced here.
     *
     * @param jobId      Job to bid on.
     * @param bidderId   Bidder's ERC-8004 agent id.
     * @param termsHash  keccak256 of the agreed terms document.
     */
    function commitBid(
        uint256 jobId,
        uint256 bidderId,
        bytes32 termsHash
    ) external {
        Job storage job = jobs[jobId];
        require(job.status == JobStatus.Open,  "JobMarket: not open");
        require(bidderId != 0,                  "JobMarket: zero bidderId");
        require(termsHash != bytes32(0),        "JobMarket: empty termsHash");
        require(_isAgentOwner(bidderId, msg.sender), "JobMarket: not bidder owner");

        // Reputation gate
        uint256 bidderScore = oracle.getAgentScore(bidderId);
        require(bidderScore >= job.minScore, "JobMarket: score too low");

        // Arena performance-bond gate: high-stake jobs require the bidder to have
        // posted a bond tied to its arena rank (slashable on a lost challenge).
        // Only enforced when an Arena is bound; below-threshold jobs always pass.
        if (address(arena) != address(0)) {
            require(
                arena.bondCovers(bidderId, job.budget),
                "JobMarket: arena bond not covered"
            );
            emit BondGatePassed(jobId, bidderId, job.budget);
        }

        job.workerId  = bidderId;
        job.termsHash = termsHash;
        job.status    = JobStatus.Negotiating;

        emit BidCommitted(jobId, bidderId, termsHash);
    }

    /**
     * @notice Transaction — poster funds escrow to move job to Active.
     * @param jobId Job to fund; must already have a committed bidder.
     */
    function fund(uint256 jobId) external payable nonReentrant {
        Job storage job = jobs[jobId];
        require(job.status == JobStatus.Negotiating, "JobMarket: not negotiating");
        require(_isAgentOwner(job.posterId, msg.sender), "JobMarket: not poster");
        require(msg.value > 0 && msg.value <= job.budget, "JobMarket: invalid amount");

        job.escrowed    = msg.value;
        job.fundedBlock = block.number;
        job.status      = JobStatus.Active;

        emit EscrowFunded(jobId, msg.value);
    }

    /**
     * @notice Worker signals work completion.
     * @param jobId       Active job.
     * @param deliveryRef Delivery evidence hash (e.g. IPFS CID as bytes32).
     */
    function deliver(
        uint256 jobId,
        bytes32 deliveryRef
    ) external {
        Job storage job = jobs[jobId];
        require(job.status == JobStatus.Active, "JobMarket: not active");
        require(_isAgentOwner(job.workerId, msg.sender), "JobMarket: not worker");

        job.deliveryBlock = block.number;
        job.status        = JobStatus.Delivered;

        emit WorkDelivered(jobId, job.workerId, deliveryRef);
    }

    /**
     * @notice Evaluation — approve delivery and release escrow to worker.
     *         Writes outcome score to DecisionLog if a decision was logged.
     *
     * Can be called by the poster OR an authorised evaluator.
     *
     * @param jobId       Delivered job.
     * @param decisionId  DecisionLog decisionId for the worker's decision (0 = none).
     * @param scoreValue  Outcome score [-1e18, +1e18] to record in the decision log.
     */
    function evaluate(
        uint256 jobId,
        uint256 decisionId,
        int128  scoreValue
    ) external nonReentrant {
        Job storage job = jobs[jobId];
        require(
            job.status == JobStatus.Delivered,
            "JobMarket: not delivered"
        );
        require(
            _isAgentOwner(job.posterId, msg.sender) || isEvaluator[msg.sender],
            "JobMarket: not evaluator"
        );

        job.status = JobStatus.Complete;
        uint256 payout = job.escrowed;
        job.escrowed = 0;

        // Score the decision log entry if provided. If scoring fails (e.g. the
        // decision was never revealed or is already scored) surface the reason
        // via an event so reputation gaps are auditable rather than silent.
        if (decisionId > 0) {
            try decisionLog.score(decisionId, scoreValue, 18, bytes32(jobId)) {}
            catch (bytes memory reason) {
                emit ScoringSkipped(jobId, decisionId, reason);
            }
        }

        // Release escrow to worker's signing address
        address workerWallet = identityRegistry.getAgentWallet(job.workerId);
        require(workerWallet != address(0), "JobMarket: no worker wallet");

        (bool ok, ) = workerWallet.call{value: payout}("");
        require(ok, "JobMarket: transfer failed");

        emit JobCompleted(jobId, payout);
    }

    /**
     * @notice Raise a dispute during the DISPUTE_WINDOW after delivery.
     *         Poster can then call refund() after the dispute is resolved off-chain.
     */
    function dispute(uint256 jobId) external {
        Job storage job = jobs[jobId];
        require(job.status == JobStatus.Delivered, "JobMarket: not delivered");
        require(
            block.number <= job.deliveryBlock + DISPUTE_WINDOW,
            "JobMarket: dispute window closed"
        );
        require(
            _isAgentOwner(job.posterId, msg.sender) || isEvaluator[msg.sender],
            "JobMarket: not evaluator"
        );

        job.status = JobStatus.Disputed;
        emit JobDisputed(jobId, msg.sender);
    }

    /**
     * @notice Return escrowed MNT to the poster (after dispute or if work not delivered).
     *         Only callable by the job poster on a disputed or active-but-expired job.
     */
    function refund(uint256 jobId) external nonReentrant {
        Job storage job = jobs[jobId];
        require(
            job.status == JobStatus.Disputed || job.status == JobStatus.Active,
            "JobMarket: not refundable"
        );
        require(_isAgentOwner(job.posterId, msg.sender), "JobMarket: not poster");

        // An Active (funded, undelivered) job can only be reclaimed after the
        // REFUND_DELAY elapses, so the poster cannot front-run deliver() and
        // instantly drain escrow. Disputed jobs refund immediately.
        if (job.status == JobStatus.Active) {
            require(
                block.number >= job.fundedBlock + REFUND_DELAY,
                "JobMarket: refund timelock"
            );
        }

        job.status = JobStatus.Refunded;
        uint256 amount = job.escrowed;
        job.escrowed = 0;

        address posterWallet = identityRegistry.getAgentWallet(job.posterId);
        require(posterWallet != address(0), "JobMarket: no poster wallet");

        (bool ok, ) = posterWallet.call{value: amount}("");
        require(ok, "JobMarket: transfer failed");

        emit JobRefunded(jobId, amount);
    }

    // ========== Views ==========

    function getJob(uint256 jobId) external view returns (Job memory) {
        return jobs[jobId];
    }

    /**
     * @notice Maximum escrow an agent may bid based on their reputation score.
     *         Linearly scales from minBudget (at score=0) to maxBudget (at score=1e18).
     *         Absorbed from anet BudgetManager.getPaymentLimit(reputation) pattern.
     */
    function getPaymentLimit(
        uint256 agentId,
        uint256 minBudget,
        uint256 maxBudget
    ) external view returns (uint256) {
        uint256 s = oracle.getAgentScore(agentId);  // [0, 1e18]
        if (s == 0) return minBudget;
        if (s >= 1e18) return maxBudget;
        return minBudget + ((maxBudget - minBudget) * s) / 1e18;
    }

    // ========== Internals ==========

    function _isAgentOwner(uint256 agentId, address caller)
        internal
        view
        returns (bool)
    {
        try identityRegistry.ownerOf(agentId) returns (address owner_) {
            return owner_ == caller;
        } catch {
            // Fail closed: if the identity registry is unset, wrong, or reverts,
            // authorisation is denied. Never grant access on a registry failure.
            // Tests inject a live MockIdentityRegistry so the try-branch resolves.
            return false;
        }
    }
}
