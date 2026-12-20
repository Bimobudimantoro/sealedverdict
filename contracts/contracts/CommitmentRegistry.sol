// SPDX-License-Identifier: MIT
pragma solidity ^0.8.28;

/// @title CommitmentRegistry
/// @notice Stores SealedVerdict verdict commitments on BNB Smart Chain testnet.
/// @dev Only an opaque commitment hash, the grade, the model id, the timestamp
///      and the registering address are stored. No document content and no
///      personal data are written onchain. The contract is ownerless: anyone
///      registers a commitment for themselves.
contract CommitmentRegistry {
    struct Commitment {
        bytes32 commitmentHash;
        string grade;
        string modelId;
        uint64 timestamp;
        address creator;
    }

    mapping(bytes32 => Commitment) private _commitments;
    mapping(bytes32 => bool) private _exists;
    uint256 private _total;

    event CommitmentRegistered(
        bytes32 indexed commitmentHash,
        address indexed creator,
        string grade,
        string modelId,
        uint64 timestamp
    );

    error CommitmentAlreadyRegistered(bytes32 commitmentHash);
    error InvalidCommitmentHash();
    error InvalidGrade(string grade);
    error EmptyModelId();
    error EmptyGrade();

    /// @notice Register a verdict commitment.
    /// @param commitmentHash Opaque commitment hash computed offchain.
    /// @param grade Eligibility grade, one of "A", "B", "C", "D".
    /// @param modelId Canonical model identifier, e.g. "z-ai/glm-5.3-flash".
    function registerCommitment(bytes32 commitmentHash, string calldata grade, string calldata modelId) external {
        if (commitmentHash == bytes32(0)) revert InvalidCommitmentHash();
        if (_exists[commitmentHash]) revert CommitmentAlreadyRegistered(commitmentHash);
        if (bytes(grade).length == 0) revert EmptyGrade();
        if (!_isValidGrade(grade)) revert InvalidGrade(grade);
        if (bytes(modelId).length == 0) revert EmptyModelId();

        uint64 ts = uint64(block.timestamp);
        _commitments[commitmentHash] = Commitment({
            commitmentHash: commitmentHash,
            grade: grade,
            modelId: modelId,
            timestamp: ts,
            creator: msg.sender
        });
        _exists[commitmentHash] = true;
        _total += 1;

        emit CommitmentRegistered(commitmentHash, msg.sender, grade, modelId, ts);
    }

    /// @notice Check whether a commitment hash is registered.
    function isRegistered(bytes32 commitmentHash) external view returns (bool) {
        return _exists[commitmentHash];
    }

    /// @notice Read the commitment record for a hash. Reverts when unknown.
    function getCommitment(bytes32 commitmentHash) external view returns (Commitment memory) {
        if (!_exists[commitmentHash]) revert InvalidCommitmentHash();
        return _commitments[commitmentHash];
    }

    /// @notice Total number of registered commitments.
    function totalCommitments() external view returns (uint256) {
        return _total;
    }

    function _isValidGrade(string calldata grade) private pure returns (bool) {
        bytes calldata g = bytes(grade);
        if (g.length != 1) return false;
        bytes1 c = g[0];
        return c == "A" || c == "B" || c == "C" || c == "D";
    }
}
