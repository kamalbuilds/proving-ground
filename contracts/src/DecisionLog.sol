// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import "./interfaces/IERC8004Identity.sol";

/**
 * @title DecisionLog
 * @notice Verifiable decision-log protocol: commit-reveal-score for AI agent actions.
 *
 * Every consequential agent action passes through this lifecycle:
 *   1. commit   — agent commits keccak256(abi.encode(decision, salt)) on-chain,
 *                 hiding intent until after execution (prevents hindsight edits).
 *   2. reveal   — agent reveals the full decision struct + salt + EIP-712 signature;
 *                 contract verifies hash integrity and that the signature was made
 *                 by the agent's registered agentWallet.
 *   3. score    — an authorised resolver records the outcome as a normalised int128
 *                 score, writing a permanent benchmark record.
 *
 * EIP-712 domain: name="ProvingGround", version="1", chainId=5003 (Mantle Sepolia),
 *                 verifyingContract=this.
 *
 * Attribution: commit-reveal pattern adapted from ERC-8004 spec (erc-8004/erc-8004-contracts)
 *              and anet agent runtime (murrlincoln/anet). Both MIT licensed.
 */
contract DecisionLog {
    using ECDSA for bytes32;

    // ========== EIP-712 Type Hashes ==========

    bytes32 public constant DOMAIN_TYPEHASH =
        keccak256(
            "EIP712Domain(string name,string version,uint256 chainId,address verifyingContract)"
        );

    /// @dev The signed payload is the full Decision struct (all fields hashed individually).
    bytes32 public constant DECISION_TYPEHASH =
        keccak256(
            "Decision(uint256 agentId,bytes32 mandateId,string actionType,bytes payload,bytes32 alloraInferenceId,string modelRunId)"
        );

    // ========== State ==========

    uint256 public decisionCounter;

    /// @dev Mapping: decisionId => commitment hash (keccak256(abi.encode(decision, salt))).
    mapping(uint256 => bytes32) public commitmentHashes;

    /// @dev Mapping: decisionId => decision metadata.
    mapping(uint256 => DecisionMeta) public decisions;

    /// @dev Mapping: decisionId => normalised outcome score.
    mapping(uint256 => int128) public decisionScores;

    /// @dev Mapping: agentId => list of all their decisionIds.
    mapping(uint256 => uint256[]) public agentDecisions;

    /// @dev Authorised score resolvers.  Owner-bootstrapped; extendable.
    mapping(address => bool) public isResolver;

    address public owner;

    /**
     * @dev ERC-8004 Identity Registry used to bind decisions to an agent's
     *      registered operational wallet. When set (non-zero), commit() requires
     *      the caller to be the agent's registered wallet (or an authorised
     *      resolver), and reveal() recovers the signature against the on-chain
     *      registered wallet rather than a caller-supplied address. When unset
     *      (address(0), e.g. in isolated unit tests) the contract falls back to
     *      the caller-supplied agentWallet in reveal().
     */
    IERC8004Identity public identityRegistry;

    // ========== Structs ==========

    /**
     * @notice Decision struct – the typed payload the agent EIP-712-signs.
     * @param agentId      ERC-8004 agent identity token id.
     * @param mandateId    Job id, policy id, or zero for ad-hoc decisions.
     * @param actionType   Human-readable action class ("swap", "hire", "pay", …).
     * @param payload      ABI-encoded action parameters (opaque to this contract).
     * @param alloraInferenceId  Allora inference id if the decision cites one; bytes32(0) otherwise.
     * @param modelRunId   Off-chain LLM run identifier for audit trails.
     */
    struct Decision {
        uint256 agentId;
        bytes32 mandateId;
        string actionType;
        bytes payload;
        bytes32 alloraInferenceId;
        string modelRunId;
    }

    /**
     * @notice On-chain metadata anchored with each decision.
     */
    struct DecisionMeta {
        uint256 agentId;
        bytes32 mandateId;
        uint256 commitBlock;
        uint256 revealBlock;
        bytes32 revealHash;   // keccak256(abi.encode(decision, salt))
        bytes32 txRef;        // execution tx hash (bytes32-cast)
        bool    scored;
    }

    // ========== Events ==========

    event DecisionCommitted(
        uint256 indexed decisionId,
        uint256 indexed agentId,
        bytes32 commitHash,
        bytes32 mandateId
    );

    event DecisionRevealed(
        uint256 indexed decisionId,
        uint256 indexed agentId,
        bytes32 decisionHash,
        bytes32 txRef
    );

    event DecisionScored(
        uint256 indexed decisionId,
        uint256 indexed agentId,
        int128  score,
        uint8   decimals,
        bytes32 outcomeRef
    );

    event ResolverUpdated(address indexed resolver, bool allowed);

    event IdentityRegistryUpdated(address indexed registry);

    // ========== Constructor ==========

    constructor() {
        owner = msg.sender;
        isResolver[msg.sender] = true;
    }

    // ========== Modifiers ==========

    modifier onlyOwner() {
        require(msg.sender == owner, "DecisionLog: not owner");
        _;
    }

    modifier onlyResolver() {
        require(isResolver[msg.sender], "DecisionLog: not resolver");
        _;
    }

    // ========== Admin ==========

    /**
     * @notice Add or remove an authorised outcome resolver.
     */
    function setResolver(address resolver, bool allowed) external onlyOwner {
        isResolver[resolver] = allowed;
        emit ResolverUpdated(resolver, allowed);
    }

    /**
     * @notice Bind the ERC-8004 Identity Registry used for caller authorisation
     *         in commit() and signer binding in reveal(). Set to a deployed
     *         registry in production; leave unset only in isolated unit tests.
     */
    function setIdentityRegistry(address registry) external onlyOwner {
        identityRegistry = IERC8004Identity(registry);
        emit IdentityRegistryUpdated(registry);
    }

    // ========== Core Protocol ==========

    /**
     * @notice Step 2 – Commit a decision hash before executing.
     * @param agentId    ERC-8004 agent id.
     * @param commitHash keccak256(abi.encode(decision, salt)) – hides intent.
     * @param mandateId  Context handle (jobId, policyId, or bytes32(0)).
     * @return decisionId Monotonically-increasing unique id for subsequent calls.
     */
    function commit(
        uint256 agentId,
        bytes32 commitHash,
        bytes32 mandateId
    ) external returns (uint256 decisionId) {
        require(agentId != 0, "DecisionLog: agentId zero");
        require(commitHash != bytes32(0), "DecisionLog: empty commit");

        // Caller auth (fail closed when a registry is configured): only the agent's
        // registered operational wallet, or an authorised resolver (e.g. PolicyFirewall),
        // may commit on behalf of an agentId. Prevents commit-spam under any agentId
        // which would otherwise inflate an agent's decision array (gas-DoS vector).
        if (address(identityRegistry) != address(0)) {
            require(
                isResolver[msg.sender] || _registeredWallet(agentId) == msg.sender,
                "DecisionLog: not agent wallet"
            );
        }

        decisionId = ++decisionCounter;

        commitmentHashes[decisionId] = commitHash;
        decisions[decisionId] = DecisionMeta({
            agentId:      agentId,
            mandateId:    mandateId,
            commitBlock:  block.number,
            revealBlock:  0,
            revealHash:   bytes32(0),
            txRef:        bytes32(0),
            scored:       false
        });
        agentDecisions[agentId].push(decisionId);

        emit DecisionCommitted(decisionId, agentId, commitHash, mandateId);
    }

    /**
     * @notice Step 5 – Reveal the decision and verify the agent's EIP-712 signature.
     *
     * Verification steps:
     *   a) keccak256(abi.encode(decision, salt)) == stored commitmentHash
     *   b) EIP-712 signature recovers to agentWallet
     *
     * The caller supplies agentWallet directly; in production the agent runtime
     * reads it from the ERC-8004 IdentityRegistry.getAgentWallet(agentId) and
     * passes it here.  This keeps the DecisionLog gas-lean (no cross-contract call).
     *
     * @param decisionId    Id from commit().
     * @param decision      Full Decision struct to reveal.
     * @param salt          Random bytes32 used in the commit.
     * @param agentSig      EIP-712 signature by the bound agentWallet.
     * @param txRef         Execution tx reference (cast from bytes32).
     * @param agentWallet   Bound wallet address (from ERC-8004 registry off-chain).
     */
    function reveal(
        uint256      decisionId,
        Decision calldata decision,
        bytes32      salt,
        bytes calldata agentSig,
        bytes32      txRef,
        address      agentWallet
    ) external {
        DecisionMeta storage meta = decisions[decisionId];
        require(meta.agentId != 0,       "DecisionLog: unknown decision");
        require(meta.revealBlock == 0,   "DecisionLog: already revealed");

        // --- bind the revealed decision to the committed agent ---
        require(decision.agentId == meta.agentId, "DecisionLog: agentId mismatch");

        // --- commit integrity ---
        bytes32 revealHash = keccak256(abi.encode(decision, salt));
        require(
            commitmentHashes[decisionId] == revealHash,
            "DecisionLog: commit mismatch"
        );

        // --- resolve the wallet the signature MUST recover to ---
        // When an identity registry is configured, bind to the agent's on-chain
        // registered wallet (caller-supplied agentWallet is ignored / cross-checked).
        // Without a registry (isolated unit tests), fall back to the supplied wallet.
        address expectedWallet = agentWallet;
        if (address(identityRegistry) != address(0)) {
            expectedWallet = _registeredWallet(meta.agentId);
        }
        require(expectedWallet != address(0), "DecisionLog: zero agentWallet");

        // --- EIP-712 signature verification ---
        bytes32 digest = _decisionDigest(decision);
        address recovered = digest.recover(agentSig);
        require(recovered == expectedWallet, "DecisionLog: wrong signer");

        // --- anchor ---
        meta.revealBlock = block.number;
        meta.revealHash  = revealHash;
        meta.txRef       = txRef;

        emit DecisionRevealed(decisionId, decision.agentId, revealHash, txRef);
    }

    /**
     * @notice Step 6 – Record the outcome score. Resolver-gated.
     * @param decisionId  Id from commit().
     * @param value       Normalised score (int128), e.g. 1e18 = perfect, -1e18 = failure.
     * @param decimals    Scale of the value (typically 18).
     * @param outcomeRef  Outcome evidence hash (e.g. price-delta tx, evaluation hash).
     */
    function score(
        uint256 decisionId,
        int128  value,
        uint8   decimals,
        bytes32 outcomeRef
    ) external onlyResolver {
        DecisionMeta storage meta = decisions[decisionId];
        require(meta.revealBlock > 0, "DecisionLog: not revealed");
        require(!meta.scored,         "DecisionLog: already scored");

        meta.scored          = true;
        decisionScores[decisionId] = value;

        emit DecisionScored(decisionId, meta.agentId, value, decimals, outcomeRef);
    }

    // ========== Views ==========

    /// @notice All decisionIds for an agent.
    function getAgentDecisions(uint256 agentId) external view returns (uint256[] memory) {
        return agentDecisions[agentId];
    }

    /// @notice Full metadata + score for a single decision.
    function getDecision(uint256 decisionId)
        external
        view
        returns (DecisionMeta memory meta, int128 s)
    {
        return (decisions[decisionId], decisionScores[decisionId]);
    }

    /// @notice Count of scored decisions (benchmark events) for an agent.
    function getScoredCount(uint256 agentId) external view returns (uint256 count) {
        uint256[] storage ids = agentDecisions[agentId];
        for (uint256 i = 0; i < ids.length; i++) {
            if (decisions[ids[i]].scored) count++;
        }
    }

    // ========== Identity Helpers ==========

    /**
     * @dev Read the agent's registered operational wallet from the ERC-8004
     *      Identity Registry. Returns address(0) if the registry reverts so
     *      callers fail closed (a zero wallet fails the require checks above).
     */
    function _registeredWallet(uint256 agentId) internal view returns (address) {
        try identityRegistry.getAgentWallet(agentId) returns (address w) {
            return w;
        } catch {
            return address(0);
        }
    }

    // ========== EIP-712 Helpers ==========

    function domainSeparator() public view returns (bytes32) {
        return keccak256(
            abi.encode(
                DOMAIN_TYPEHASH,
                keccak256(bytes("ProvingGround")),
                keccak256(bytes("1")),
                block.chainid,
                address(this)
            )
        );
    }

    function _decisionDigest(Decision calldata d) internal view returns (bytes32) {
        bytes32 structHash = keccak256(
            abi.encode(
                DECISION_TYPEHASH,
                d.agentId,
                d.mandateId,
                keccak256(bytes(d.actionType)),
                keccak256(d.payload),
                d.alloraInferenceId,
                keccak256(bytes(d.modelRunId))
            )
        );
        return keccak256(abi.encodePacked("\x19\x01", domainSeparator(), structHash));
    }
}
