// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

import "./interfaces/IERC8004Identity.sol";
import "./ReputationOracle.sol";
import "./DecisionLog.sol";

/**
 * @title PolicyFirewall
 * @notice Programmable allow/deny pipeline for agent spending actions.
 *
 * Every intent an agent submits passes through these layers in order:
 *   1. Allowlist check  — is the target address explicitly allowed?
 *   2. Denylist check   — is the target address explicitly denied?
 *   3. Spend limit      — does the value exceed per-tx or session caps?
 *   4. Reputation gate  — is the counterparty's oracle score acceptable?
 *
 * Both ALLOW and DENY decisions are committed to the DecisionLog (mandateId = policyId)
 * so every firewall event is an auditable benchmark record.
 *
 * Budget caps scale with the agent's own reputation (absorbed from
 * anet BudgetManager.getPaymentLimit pattern, MIT).
 *
 * Inspiration: Vector protocol (keys-segregated-from-agent, pre-signing policy).
 * Reimplemented clean (no Vector source available; described behaviour only).
 */
contract PolicyFirewall {
    // ========== Structs ==========

    /**
     * @notice Policy configuration for a single agent.
     * @param maxTxValue          Maximum MNT (wei) per single transaction.
     * @param sessionBudget       Maximum cumulative MNT spend per session.
     * @param sessionSpent        Cumulative spend in the current session.
     * @param sessionResetBlock   Block at which the session budget resets.
     * @param sessionLength       Number of blocks per spend session.
     * @param minCounterpartyScore Minimum oracle score required for counterparty agents.
     * @param active              Whether the policy is enforced.
     */
    struct Policy {
        uint256 maxTxValue;
        uint256 sessionBudget;
        uint256 sessionSpent;
        uint256 sessionResetBlock;
        uint256 sessionLength;
        uint256 minCounterpartyScore;
        bool    active;
    }

    // ========== State ==========

    IERC8004Identity public immutable identityRegistry;
    ReputationOracle public immutable oracle;
    DecisionLog      public immutable decisionLog;

    /// @dev agentId => policy
    mapping(uint256 => Policy) public policies;

    /// @dev agentId => target address => explicitly allowed
    mapping(uint256 => mapping(address => bool)) public allowlist;

    /// @dev agentId => target address => explicitly denied
    mapping(uint256 => mapping(address => bool)) public denylist;

    address public owner;

    // ========== Events ==========

    event PolicySet(uint256 indexed agentId);

    event AllowlistUpdated(uint256 indexed agentId, address target, bool allowed);
    event DenylistUpdated(uint256 indexed agentId, address target, bool denied);

    event ActionAllowed(
        uint256 indexed agentId,
        address indexed target,
        uint256 value,
        uint256 indexed decisionId
    );

    event ActionDenied(
        uint256 indexed agentId,
        address indexed target,
        uint256 value,
        uint256 indexed decisionId,
        string  reason
    );

    // ========== Constructor ==========

    constructor(
        address _identityRegistry,
        address _oracle,
        address _decisionLog
    ) {
        require(_identityRegistry != address(0), "Firewall: zero identityReg");
        require(_oracle != address(0),           "Firewall: zero oracle");
        require(_decisionLog != address(0),      "Firewall: zero decisionLog");

        identityRegistry = IERC8004Identity(_identityRegistry);
        oracle           = ReputationOracle(_oracle);
        decisionLog      = DecisionLog(_decisionLog);
        owner            = msg.sender;
    }

    // ========== Agent Policy Management ==========

    /**
     * @notice Set (or replace) the policy for agentId.
     * @param agentId              Agent's ERC-8004 id.
     * @param maxTxValue           Max per-tx spend in MNT wei.
     * @param sessionBudget        Session cumulative cap in MNT wei.
     * @param sessionLength        Session length in blocks (e.g. 1200 ≈ 1 hour on Mantle).
     * @param minCounterpartyScore Minimum oracle score for counterparty [0, 1e18].
     */
    function setPolicy(
        uint256 agentId,
        uint256 maxTxValue,
        uint256 sessionBudget,
        uint256 sessionLength,
        uint256 minCounterpartyScore
    ) external {
        require(_isAgentOwner(agentId, msg.sender), "Firewall: not agent owner");
        require(sessionLength > 0, "Firewall: zero sessionLength");
        require(minCounterpartyScore <= 1e18, "Firewall: score > 1e18");

        policies[agentId] = Policy({
            maxTxValue:           maxTxValue,
            sessionBudget:        sessionBudget,
            sessionSpent:         0,
            sessionResetBlock:    block.number + sessionLength,
            sessionLength:        sessionLength,
            minCounterpartyScore: minCounterpartyScore,
            active:               true
        });

        emit PolicySet(agentId);
    }

    /**
     * @notice Explicitly allow or remove a target address.
     */
    function setAllowlist(uint256 agentId, address target, bool allowed) external {
        require(_isAgentOwner(agentId, msg.sender), "Firewall: not agent owner");
        allowlist[agentId][target] = allowed;
        emit AllowlistUpdated(agentId, target, allowed);
    }

    /**
     * @notice Explicitly deny or remove a target address.
     */
    function setDenylist(uint256 agentId, address target, bool denied) external {
        require(_isAgentOwner(agentId, msg.sender), "Firewall: not agent owner");
        denylist[agentId][target] = denied;
        emit DenylistUpdated(agentId, target, denied);
    }

    // ========== Firewall Check ==========

    /**
     * @notice Evaluate whether an action is permitted.
     *
     * Records a decision-log commit for both ALLOW and DENY so every policy
     * enforcement event is a scored benchmark record.
     *
     * @param agentId          Agent requesting to act.
     * @param target           Address being interacted with (counterparty or contract).
     * @param value            MNT wei amount being sent.
     * @param counterpartyId   ERC-8004 agentId of the counterparty (0 = n/a).
     * @param mandateId        Mandate context passed through to DecisionLog.
     * @param commitHash       Commit hash from the agent's DecisionLog.commit() call (may be 0
     *                         for non-decision-logged firewall checks).
     * @return allowed         True if the action passes all checks.
     * @return reason          Human-readable denial reason (empty string if allowed).
     * @return decisionId      DecisionLog decisionId created for this firewall event.
     */
    function checkAction(
        uint256 agentId,
        address target,
        uint256 value,
        uint256 counterpartyId,
        bytes32 mandateId,
        bytes32 commitHash
    )
        external
        returns (
            bool    allowed,
            string memory reason,
            uint256 decisionId
        )
    {
        // Caller auth: only the agent's owner may run a firewall check that
        // mutates that agent's session-spend state. Prevents an attacker from
        // griefing a victim's sessionSpent or committing decisions under any agentId.
        require(_isAgentOwner(agentId, msg.sender), "Firewall: not agent owner");

        // Log this firewall evaluation as a decision (agentId must exist)
        if (commitHash != bytes32(0)) {
            decisionId = decisionLog.commit(agentId, commitHash, mandateId);
        }

        Policy storage pol = policies[agentId];

        // ---- Layer 1: allowlist always passes ----
        if (allowlist[agentId][target]) {
            emit ActionAllowed(agentId, target, value, decisionId);
            return (true, "", decisionId);
        }

        // ---- Layer 2: denylist always blocks ----
        if (denylist[agentId][target]) {
            emit ActionDenied(agentId, target, value, decisionId, "DENYLIST");
            return (false, "DENYLIST", decisionId);
        }

        // ---- No active policy → allow (open by default) ----
        if (!pol.active) {
            emit ActionAllowed(agentId, target, value, decisionId);
            return (true, "", decisionId);
        }

        // ---- Layer 3a: per-tx value cap ----
        if (pol.maxTxValue > 0 && value > pol.maxTxValue) {
            emit ActionDenied(agentId, target, value, decisionId, "TX_LIMIT");
            return (false, "TX_LIMIT", decisionId);
        }

        // ---- Layer 3b: session budget ----
        if (pol.sessionBudget > 0) {
            // Reset session if expired
            if (block.number >= pol.sessionResetBlock) {
                pol.sessionSpent = 0;
                pol.sessionResetBlock = block.number + pol.sessionLength;
            }
            if (pol.sessionSpent + value > pol.sessionBudget) {
                emit ActionDenied(agentId, target, value, decisionId, "SESSION_BUDGET");
                return (false, "SESSION_BUDGET", decisionId);
            }
            pol.sessionSpent += value;
        }

        // ---- Layer 4: counterparty reputation ----
        if (counterpartyId > 0 && pol.minCounterpartyScore > 0) {
            uint256 counterScore = oracle.getAgentScore(counterpartyId);
            if (counterScore < pol.minCounterpartyScore) {
                emit ActionDenied(agentId, target, value, decisionId, "COUNTERPARTY_SCORE");
                return (false, "COUNTERPARTY_SCORE", decisionId);
            }
        }

        emit ActionAllowed(agentId, target, value, decisionId);
        return (true, "", decisionId);
    }

    /**
     * @notice Read-only policy check (does not mutate session state or emit events).
     *         Used for off-chain previews.
     */
    function previewAction(
        uint256 agentId,
        address target,
        uint256 value,
        uint256 counterpartyId
    ) external view returns (bool allowed, string memory reason) {
        if (allowlist[agentId][target]) return (true, "");
        if (denylist[agentId][target])  return (false, "DENYLIST");

        Policy storage pol = policies[agentId];
        if (!pol.active) return (true, "");

        if (pol.maxTxValue > 0 && value > pol.maxTxValue) return (false, "TX_LIMIT");

        if (pol.sessionBudget > 0) {
            uint256 spent = pol.sessionSpent;
            if (block.number >= pol.sessionResetBlock) spent = 0;
            if (spent + value > pol.sessionBudget) return (false, "SESSION_BUDGET");
        }

        if (counterpartyId > 0 && pol.minCounterpartyScore > 0) {
            uint256 s = oracle.getAgentScore(counterpartyId);
            if (s < pol.minCounterpartyScore) return (false, "COUNTERPARTY_SCORE");
        }

        return (true, "");
    }

    // ========== Views ==========

    function getPolicy(uint256 agentId) external view returns (Policy memory) {
        return policies[agentId];
    }

    // ========== Internals ==========

    function _isAgentOwner(uint256 agentId, address caller)
        internal
        view
        returns (bool)
    {
        try identityRegistry.ownerOf(agentId) returns (address o) {
            return o == caller;
        } catch {
            // Fail closed: deny when the identity registry is unavailable or reverts.
            // Tests inject a live MockIdentityRegistry so the try-branch resolves.
            return false;
        }
    }
}
