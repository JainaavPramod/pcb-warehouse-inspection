const { expect } = require("chai");
const { ethers } = require("hardhat");

describe("InspectionProvenance", function () {
  async function deployFixture() {
    const [deployer, operator] = await ethers.getSigners();
    const Factory = await ethers.getContractFactory("InspectionProvenance");
    const contract = await Factory.deploy();
    await contract.waitForDeployment();
    return { contract, deployer, operator };
  }

  const SAMPLE = {
    inspectionId: "INSP-2026-0001",
    shipmentId: "SHIP-2026-001",
    productId: "PCB-001",
    modelVersion: "efficientad-pcb1-v1",
    policyVersion: "triage-v1",
    aiRecommendation: "HUMAN_VERIFICATION",
    evidenceHash: ethers.sha256(ethers.toUtf8Bytes("canonical-evidence-payload-v1")),
    tamperedHash: ethers.sha256(ethers.toUtf8Bytes("tampered-evidence-payload-v1")),
    finalDecision: "REJECT",
    inspectorId: "inspector-alice",
    decisionHash: ethers.sha256(ethers.toUtf8Bytes("canonical-decision-payload-v1")),
  };

  it("registers an inspection and returns the full provenance struct", async function () {
    const { contract, deployer } = await deployFixture();

    expect(await contract.owner()).to.equal(deployer.address);
    expect(await contract.totalInspections()).to.equal(0);

    await expect(
      contract.registerInspection(
        SAMPLE.inspectionId,
        SAMPLE.shipmentId,
        SAMPLE.productId,
        SAMPLE.modelVersion,
        SAMPLE.policyVersion,
        SAMPLE.aiRecommendation,
        SAMPLE.evidenceHash
      )
    ).to.emit(contract, "InspectionRegistered");

    expect(await contract.totalInspections()).to.equal(1);

    const record = await contract.getInspection(SAMPLE.inspectionId);
    expect(record.inspectionId).to.equal(SAMPLE.inspectionId);
    expect(record.shipmentId).to.equal(SAMPLE.shipmentId);
    expect(record.productId).to.equal(SAMPLE.productId);
    expect(record.modelVersion).to.equal(SAMPLE.modelVersion);
    expect(record.policyVersion).to.equal(SAMPLE.policyVersion);
    expect(record.aiRecommendation).to.equal(SAMPLE.aiRecommendation);
    expect(record.evidenceHash).to.equal(SAMPLE.evidenceHash);
    expect(record.registeredAt).to.be.gt(0);
    expect(record.finalDecision).to.equal("");
    expect(record.inspectorId).to.equal("");
    expect(record.decisionHash).to.equal(ethers.ZeroHash);
    expect(record.decidedAt).to.equal(0);
    expect(record.exists).to.equal(true);
    expect(record.finalized).to.equal(false);
  });

  it("rejects duplicate inspection IDs and invalid inputs", async function () {
    const { contract } = await deployFixture();

    await contract.registerInspection(
      SAMPLE.inspectionId,
      SAMPLE.shipmentId,
      SAMPLE.productId,
      SAMPLE.modelVersion,
      SAMPLE.policyVersion,
      SAMPLE.aiRecommendation,
      SAMPLE.evidenceHash
    );

    await expect(
      contract.registerInspection(
        SAMPLE.inspectionId,
        "SHIP-OTHER",
        "PCB-002",
        SAMPLE.modelVersion,
        SAMPLE.policyVersion,
        "ACCEPT_RECOMMENDED",
        SAMPLE.tamperedHash
      )
    ).to.be.revertedWith("Inspection already registered");

    await expect(
      contract.registerInspection(
        "",
        SAMPLE.shipmentId,
        SAMPLE.productId,
        SAMPLE.modelVersion,
        SAMPLE.policyVersion,
        SAMPLE.aiRecommendation,
        SAMPLE.evidenceHash
      )
    ).to.be.revertedWith("Inspection ID required");

    await expect(
      contract.registerInspection(
        "INSP-ZERO-HASH",
        SAMPLE.shipmentId,
        SAMPLE.productId,
        SAMPLE.modelVersion,
        SAMPLE.policyVersion,
        SAMPLE.aiRecommendation,
        ethers.ZeroHash
      )
    ).to.be.revertedWith("Evidence hash required");
  });

  it("records final human decision onto an existing inspection and blocks re-finalization", async function () {
    const { contract } = await deployFixture();

    await expect(
      contract.recordFinalDecision(
        "MISSING-INSP",
        SAMPLE.finalDecision,
        SAMPLE.inspectorId,
        SAMPLE.decisionHash
      )
    ).to.be.revertedWith("Inspection not registered");

    await contract.registerInspection(
      SAMPLE.inspectionId,
      SAMPLE.shipmentId,
      SAMPLE.productId,
      SAMPLE.modelVersion,
      SAMPLE.policyVersion,
      SAMPLE.aiRecommendation,
      SAMPLE.evidenceHash
    );

    await expect(
      contract.recordFinalDecision(
        SAMPLE.inspectionId,
        SAMPLE.finalDecision,
        SAMPLE.inspectorId,
        SAMPLE.decisionHash
      )
    ).to.emit(contract, "FinalDecisionRecorded");

    const record = await contract.getInspection(SAMPLE.inspectionId);
    expect(record.finalDecision).to.equal(SAMPLE.finalDecision);
    expect(record.inspectorId).to.equal(SAMPLE.inspectorId);
    expect(record.decisionHash).to.equal(SAMPLE.decisionHash);
    expect(record.decidedAt).to.be.gt(0);
    expect(record.finalized).to.equal(true);
    // Stage 1 evidence remains immutable
    expect(record.evidenceHash).to.equal(SAMPLE.evidenceHash);
    expect(record.aiRecommendation).to.equal(SAMPLE.aiRecommendation);

    await expect(
      contract.recordFinalDecision(
        SAMPLE.inspectionId,
        "ACCEPT",
        "inspector-mallory",
        SAMPLE.tamperedHash
      )
    ).to.be.revertedWith("Final decision already recorded");
  });

  it("verifies valid evidence hashes and detects tampered or missing hashes", async function () {
    const { contract } = await deployFixture();

    expect(
      await contract.verifyEvidenceHash("NONEXISTENT", SAMPLE.evidenceHash)
    ).to.equal(false);

    await expect(contract.getInspection("NONEXISTENT")).to.be.revertedWith(
      "Inspection not found"
    );

    await contract.registerInspection(
      SAMPLE.inspectionId,
      SAMPLE.shipmentId,
      SAMPLE.productId,
      SAMPLE.modelVersion,
      SAMPLE.policyVersion,
      SAMPLE.aiRecommendation,
      SAMPLE.evidenceHash
    );

    expect(
      await contract.verifyEvidenceHash(SAMPLE.inspectionId, SAMPLE.evidenceHash)
    ).to.equal(true);

    expect(
      await contract.verifyEvidenceHash(SAMPLE.inspectionId, SAMPLE.tamperedHash)
    ).to.equal(false);

    await contract.recordFinalDecision(
      SAMPLE.inspectionId,
      SAMPLE.finalDecision,
      SAMPLE.inspectorId,
      SAMPLE.decisionHash
    );

    expect(
      await contract.verifyEvidenceHash(SAMPLE.inspectionId, SAMPLE.evidenceHash)
    ).to.equal(true);
    expect(
      await contract.verifyEvidenceHash(SAMPLE.inspectionId, SAMPLE.tamperedHash)
    ).to.equal(false);
  });
});
