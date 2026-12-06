// SPDX-License-Identifier: MIT
pragma solidity ^0.8.24;

/// @notice Minimal on-chain registry linking an agent address to an owning account
///         and a resolvable agent card URI. No external dependencies.
contract AgentRegistry {
    struct Agent {
        address owner;
        address agent;
        string cardURI;
    }

    uint256 public nextAgentId = 1;
    mapping(uint256 agentId => Agent agent) private _agents;

    event AgentRegistered(
        uint256 indexed agentId,
        address indexed owner,
        address agent,
        string cardURI
    );

    function registerAgent(
        address agent,
        string calldata cardURI
    ) external returns (uint256 agentId) {
        require(agent != address(0), "AgentRegistry: zero agent");
        agentId = nextAgentId++;
        _agents[agentId] = Agent({
            owner: msg.sender,
            agent: agent,
            cardURI: cardURI
        });
        emit AgentRegistered(agentId, msg.sender, agent, cardURI);
    }

    function ownerOf(uint256 agentId) external view returns (address) {
        return _agents[agentId].owner;
    }

    function agentCard(uint256 agentId) external view returns (string memory) {
        return _agents[agentId].cardURI;
    }

    function agentOf(uint256 agentId) external view returns (address) {
        return _agents[agentId].agent;
    }
}
