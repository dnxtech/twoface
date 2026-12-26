// SPDX-License-Identifier: MIT
pragma solidity 0.8.28;

/// @notice Demo only, unaudited, testnet. A token sold by its own contract.
contract MemeToken {
    string public constant name = "Two Faces";
    string public constant symbol = "TWO";
    uint8 public constant decimals = 18;
    uint256 public constant PRICE = 0.001 ether;

    address public immutable owner = msg.sender;
    uint256 public totalSupply;
    mapping(address => uint256) public balanceOf;
    mapping(address => mapping(address => uint256)) public allowance;

    event Transfer(address indexed from, address indexed to, uint256 value);
    event Approval(address indexed owner, address indexed spender, uint256 value);

    function buy() external payable {
        require(msg.value == PRICE, "price is 0.001");
        totalSupply += 1 ether;
        balanceOf[msg.sender] += 1 ether;
        emit Transfer(address(0), msg.sender, 1 ether);
    }

    function approve(address spender, uint256 value) external returns (bool) {
        allowance[msg.sender][spender] = value;
        emit Approval(msg.sender, spender, value);
        return true;
    }

    function transfer(address to, uint256 value) external returns (bool) {
        _move(msg.sender, to, value);
        return true;
    }

    function transferFrom(address from, address to, uint256 value) external returns (bool) {
        uint256 allowed = allowance[from][msg.sender];
        if (allowed != type(uint256).max) allowance[from][msg.sender] = allowed - value;
        _move(from, to, value);
        return true;
    }

    function withdraw() external {
        require(msg.sender == owner, "not owner");
        (bool sent,) = owner.call{value: address(this).balance}("");
        require(sent, "send failed");
    }

    function _move(address from, address to, uint256 value) private {
        balanceOf[from] -= value;
        balanceOf[to] += value;
        emit Transfer(from, to, value);
    }
}
