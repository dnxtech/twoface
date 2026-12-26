// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {TwofaceRegistry} from "../src/TwofaceRegistry.sol";

interface Vm {
    function prank(address) external;
}

contract TwofaceRegistryTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    TwofaceRegistry private registry = new TwofaceRegistry();
    bytes32 private constant SITE = keccak256("https://dapp.test");

    function hashes() private pure returns (bytes32[] memory list) {
        list = new bytes32[](2);
        list[0] = sha256("app");
        list[1] = sha256("vendor");
    }

    function test_publishThenCheck() public {
        registry.publish(SITE, hashes());
        bytes32[] memory asked = hashes();
        asked[1] = sha256("drainer");
        bool[] memory found = registry.check(address(this), SITE, asked);
        require(found[0] && !found[1], "wrong result");
    }

    function test_anotherPublisherCannotVouchForMe() public {
        // built first: hashes() calls sha256, and vm.prank only covers the next call
        bytes32[] memory list = hashes();
        vm.prank(address(0xBAD));
        registry.publish(SITE, list);
        require(registry.check(address(0xBAD), SITE, list)[0], "attacker did not publish");
        require(!registry.check(address(this), SITE, list)[0], "attacker publish counted");
    }

    function test_releaseIsPerSite() public {
        registry.publish(SITE, hashes());
        require(!registry.check(address(this), keccak256("https://evil.test"), hashes())[0], "leaked across sites");
    }

    function test_revoke() public {
        registry.publish(SITE, hashes());
        registry.revoke(SITE, hashes());
        require(!registry.check(address(this), SITE, hashes())[0], "still released");
    }
}
