// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/**
 * @title IERC8004Identity
 * @notice Minimal interface for the ERC-8004 Identity Registry.
 *
 * Canonical mainnet address : 0x8004A169FB4a3325136EB29fA0ceB6D2e539a432
 * Canonical testnet address  : 0x8004A818BFB912233c491871b3d84c89A494BD9e
 * Self-deploy via SAFE Singleton Factory (CREATE2 vanity flow, VANITY_DEPLOYMENT_GUIDE.md).
 *
 * ABI source: erc-8004/erc-8004-contracts (MIT)
 * Signatures absorbed from: murrlincoln/anet src/core/registry/register.ts (MIT)
 */
interface IERC8004Identity {
    // ---- Registration ----

    /**
     * @notice Mint an agent identity NFT.
     * @param agentURI  IPFS/HTTPS URI pointing to the agent registration file (JSON).
     * @return agentId  The minted token id.
     */
    function register(string calldata agentURI) external returns (uint256 agentId);

    /**
     * @notice Bind an operational agentWallet to an agent identity.
     * @param agentId   Token id.
     * @param wallet    The operational wallet address.
     * @param deadline  EIP-712 sig deadline.
     * @param sig       EIP-712 signature authorising the binding.
     */
    function setAgentWallet(
        uint256 agentId,
        address wallet,
        uint256 deadline,
        bytes calldata sig
    ) external;

    /**
     * @notice Attach arbitrary metadata tags to an agent.
     */
    function setMetadata(uint256 agentId, string calldata key, string calldata value) external;

    // ---- Reads ----

    /// @notice Returns the ERC-721 owner of the identity NFT.
    function ownerOf(uint256 agentId) external view returns (address);

    /// @notice Returns the operational wallet bound to agentId.
    function getAgentWallet(uint256 agentId) external view returns (address);

    /// @notice Returns the agent registration file URI.
    function tokenURI(uint256 agentId) external view returns (string memory);

    /// @notice Returns a metadata value for a given key.
    function getMetadata(uint256 agentId, string calldata key)
        external
        view
        returns (string memory);
}
