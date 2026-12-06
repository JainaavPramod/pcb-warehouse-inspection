// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/**
 * @title InspectionProvenance
 * @notice Two-stage tamper-evident provenance ledger for AI-based PCB warehouse receiving inspection.
 *
 * Stage 1 (registerInspection): Anchors the AI output and canonical SHA-256 evidence hash
 * immediately after CNN inference to prevent tampering prior to human review.
 *
 * Stage 2 (recordFinalDecision): Anchors the final human receiving decision and decision hash
 * onto the existing immutable inspection record.
 */
contract InspectionProvenance {
    struct InspectionRecord {
        string inspectionId;
        string shipmentId;
        string productId;
        string modelVersion;
        string policyVersion;
        string aiRecommendation;
        bytes32 evidenceHash;
        uint256 registeredAt;
        string finalDecision;
        string inspectorId;
        bytes32 decisionHash;
        uint256 decidedAt;
        bool exists;
        bool finalized;
    }

    address public immutable owner;
    mapping(string => InspectionRecord) private records;
    string[] private inspectionIds;

    event InspectionRegistered(
        string indexed inspectionIdIndexed,
        string inspectionId,
        string shipmentId,
        string productId,
        string modelVersion,
        string policyVersion,
        string aiRecommendation,
        bytes32 evidenceHash,
        uint256 registeredAt
    );

    event FinalDecisionRecorded(
        string indexed inspectionIdIndexed,
        string inspectionId,
        string finalDecision,
        string inspectorId,
        bytes32 decisionHash,
        uint256 decidedAt
    );

    constructor() {
        owner = msg.sender;
    }

    /**
     * @notice Stage 1: Register an inspection record immediately after CNN inference.
     */
    function registerInspection(
        string calldata inspectionId,
        string calldata shipmentId,
        string calldata productId,
        string calldata modelVersion,
        string calldata policyVersion,
        string calldata aiRecommendation,
        bytes32 evidenceHash
    ) external {
        require(bytes(inspectionId).length > 0, "Inspection ID required");
        require(!records[inspectionId].exists, "Inspection already registered");
        require(bytes(shipmentId).length > 0, "Shipment ID required");
        require(bytes(productId).length > 0, "Product ID required");
        require(bytes(modelVersion).length > 0, "Model version required");
        require(bytes(policyVersion).length > 0, "Policy version required");
        require(bytes(aiRecommendation).length > 0, "AI recommendation required");
        require(evidenceHash != bytes32(0), "Evidence hash required");

        uint256 ts = block.timestamp;
        records[inspectionId] = InspectionRecord({
            inspectionId: inspectionId,
            shipmentId: shipmentId,
            productId: productId,
            modelVersion: modelVersion,
            policyVersion: policyVersion,
            aiRecommendation: aiRecommendation,
            evidenceHash: evidenceHash,
            registeredAt: ts,
            finalDecision: "",
            inspectorId: "",
            decisionHash: bytes32(0),
            decidedAt: 0,
            exists: true,
            finalized: false
        });
        inspectionIds.push(inspectionId);

        emit InspectionRegistered(
            inspectionId,
            inspectionId,
            shipmentId,
            productId,
            modelVersion,
            policyVersion,
            aiRecommendation,
            evidenceHash,
            ts
        );
    }

    /**
     * @notice Stage 2: Anchor final human review decision to an existing inspection record.
     */
    function recordFinalDecision(
        string calldata inspectionId,
        string calldata finalDecision,
        string calldata inspectorId,
        bytes32 decisionHash
    ) external {
        InspectionRecord storage rec = records[inspectionId];
        require(rec.exists, "Inspection not registered");
        require(!rec.finalized, "Final decision already recorded");
        require(bytes(finalDecision).length > 0, "Final decision required");
        require(bytes(inspectorId).length > 0, "Inspector ID required");
        require(decisionHash != bytes32(0), "Decision hash required");

        uint256 ts = block.timestamp;
        rec.finalDecision = finalDecision;
        rec.inspectorId = inspectorId;
        rec.decisionHash = decisionHash;
        rec.decidedAt = ts;
        rec.finalized = true;

        emit FinalDecisionRecorded(
            inspectionId,
            inspectionId,
            finalDecision,
            inspectorId,
            decisionHash,
            ts
        );
    }

    /**
     * @notice Retrieve the full on-chain provenance record for a given inspection ID.
     */
    function getInspection(string calldata inspectionId)
        external
        view
        returns (InspectionRecord memory)
    {
        require(records[inspectionId].exists, "Inspection not found");
        return records[inspectionId];
    }

    /**
     * @notice Verify whether a candidate SHA-256 evidence hash matches the on-chain hash.
     */
    function verifyEvidenceHash(string calldata inspectionId, bytes32 candidateHash)
        external
        view
        returns (bool)
    {
        if (!records[inspectionId].exists) {
            return false;
        }
        return records[inspectionId].evidenceHash == candidateHash;
    }

    /**
     * @notice Total number of registered inspections on-chain.
     */
    function totalInspections() external view returns (uint256) {
        return inspectionIds.length;
    }
}
