// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

import {MemeToken} from "../src/MemeToken.sol";

interface Vm {
    function prank(address) external;
    function deal(address, uint256) external;
    function expectRevert() external;
}

contract MemeTokenTest {
    Vm private constant vm = Vm(address(uint160(uint256(keccak256("hevm cheat code")))));
    MemeToken private token = new MemeToken();

    receive() external payable {}

    function test_buyMintsOneToken() public {
        token.buy{value: 0.001 ether}();
        require(token.balanceOf(address(this)) == 1 ether && token.totalSupply() == 1 ether, "not minted");
    }

    function test_wrongPriceReverts() public {
        vm.expectRevert();
        token.buy{value: 1 wei}();
    }

    function test_unlimitedApprovalLetsSpenderDrain() public {
        token.buy{value: 0.001 ether}();
        address thief = address(0xBAD);
        token.approve(thief, type(uint256).max);
        vm.prank(thief);
        token.transferFrom(address(this), thief, 1 ether);
        require(token.balanceOf(thief) == 1 ether, "not drained");
    }

    function test_onlyOwnerWithdraws() public {
        token.buy{value: 0.001 ether}();
        vm.prank(address(0xBAD));
        vm.expectRevert();
        token.withdraw();
        uint256 before = address(this).balance;
        token.withdraw();
        require(address(this).balance == before + 0.001 ether, "not withdrawn");
    }
}
