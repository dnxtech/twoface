// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Release hashes per publisher and site. Anyone may publish under their own address;
/// readers decide which publisher to trust for a site.
contract TwofaceRegistry {
    mapping(address publisher => mapping(bytes32 originHash => mapping(bytes32 scriptHash => bool))) private released;

    event Published(address indexed publisher, bytes32 indexed originHash, bytes32 scriptHash);
    event Revoked(address indexed publisher, bytes32 indexed originHash, bytes32 scriptHash);

    function publish(bytes32 originHash, bytes32[] calldata scriptHashes) external {
        for (uint256 i = 0; i < scriptHashes.length; i++) {
            released[msg.sender][originHash][scriptHashes[i]] = true;
            emit Published(msg.sender, originHash, scriptHashes[i]);
        }
    }

    function revoke(bytes32 originHash, bytes32[] calldata scriptHashes) external {
        for (uint256 i = 0; i < scriptHashes.length; i++) {
            released[msg.sender][originHash][scriptHashes[i]] = false;
            emit Revoked(msg.sender, originHash, scriptHashes[i]);
        }
    }

    function check(address publisher, bytes32 originHash, bytes32[] calldata scriptHashes)
        external
        view
        returns (bool[] memory found)
    {
        found = new bool[](scriptHashes.length);
        for (uint256 i = 0; i < scriptHashes.length; i++) {
            found[i] = released[publisher][originHash][scriptHashes[i]];
        }
    }
}
