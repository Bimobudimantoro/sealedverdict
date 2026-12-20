import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

const MODEL = "z-ai/glm-5.3-flash";
const HASH_A = "0x" + "11".repeat(32);
const HASH_B = "0x" + "22".repeat(32);

describe("CommitmentRegistry", function () {
  async function deploy() {
    const [owner, other] = await ethers.getSigners();
    const registry = await ethers.deployContract("CommitmentRegistry");
    await registry.waitForDeployment();
    return { registry, owner, other };
  }

  it("registers a commitment and emits CommitmentRegistered", async function () {
    const { registry, owner } = await deploy();
    const tx = registry.registerCommitment(HASH_A, "A", MODEL);
    await expect(tx)
      .to.emit(registry, "CommitmentRegistered")
      .withArgs(HASH_A, owner.address, "A", MODEL, (ts: bigint) => ts > 0n);

    const stored = await registry.getCommitment(HASH_A);
    expect(stored.commitmentHash).to.equal(HASH_A);
    expect(stored.grade).to.equal("A");
    expect(stored.modelId).to.equal(MODEL);
    expect(stored.creator).to.equal(owner.address);
    expect(stored.timestamp).to.be.greaterThan(0n);
    expect(await registry.isRegistered(HASH_A)).to.equal(true);
  });

  it("accepts every allowed grade A/B/C/D", async function () {
    const { registry } = await deploy();
    const grades = ["A", "B", "C", "D"];
    for (let i = 0; i < grades.length; i++) {
      const hash = "0x" + String(i + 1).padStart(2, "0").repeat(32);
      await registry.registerCommitment(hash, grades[i], MODEL);
      expect((await registry.getCommitment(hash)).grade).to.equal(grades[i]);
    }
    expect(await registry.totalCommitments()).to.equal(4n);
  });

  it("records msg.sender as creator", async function () {
    const { registry, other } = await deploy();
    await registry.connect(other).registerCommitment(HASH_A, "B", MODEL);
    expect((await registry.getCommitment(HASH_A)).creator).to.equal(other.address);
  });

  it("rejects zero commitment hash", async function () {
    const { registry } = await deploy();
    await expect(registry.registerCommitment("0x" + "00".repeat(32), "A", MODEL))
      .to.be.revertedWithCustomError(registry, "InvalidCommitmentHash");
  });

  it("rejects invalid grades", async function () {
    const { registry } = await deploy();
    for (const bad of ["E", "a", "F", "AA", "1"]) {
      await expect(registry.registerCommitment(HASH_A, bad, MODEL))
        .to.be.revertedWithCustomError(registry, "InvalidGrade");
    }
    await expect(registry.registerCommitment(HASH_A, "", MODEL))
      .to.be.revertedWithCustomError(registry, "EmptyGrade");
  });

  it("rejects empty model id", async function () {
    const { registry } = await deploy();
    await expect(registry.registerCommitment(HASH_A, "A", ""))
      .to.be.revertedWithCustomError(registry, "EmptyModelId");
  });

  it("rejects duplicate commitment", async function () {
    const { registry } = await deploy();
    await registry.registerCommitment(HASH_A, "A", MODEL);
    await expect(registry.registerCommitment(HASH_A, "C", MODEL))
      .to.be.revertedWithCustomError(registry, "CommitmentAlreadyRegistered");
    expect(await registry.totalCommitments()).to.equal(1n);
  });

  it("reverts getCommitment for unknown hash and reports isRegistered false", async function () {
    const { registry } = await deploy();
    expect(await registry.isRegistered(HASH_B)).to.equal(false);
    await expect(registry.getCommitment(HASH_B))
      .to.be.revertedWithCustomError(registry, "InvalidCommitmentHash");
  });
});
