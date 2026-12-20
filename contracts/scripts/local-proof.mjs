// Local end-to-end proof on a local Hardhat EDR node started with --chain-id 97.
// This is NOT BSC testnet: it proves the deploy/register/read/verify code path
// against a real EVM JSON-RPC on the same chain id. BSC testnet deployment is
// still done only by scripts/deploy-testnet.mjs with a funded testnet key.
//
// Usage:
//   npx hardhat node --chain-id 97 --port 8546        (in contracts/)
//   node contracts/scripts/local-proof.mjs <receipt.json> [rpcUrl]
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonRpcProvider, Wallet, ContractFactory, Contract } from "ethers";

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, "..", "..");
const artifactPath = join(repo, "contracts", "artifacts", "contracts", "CommitmentRegistry.sol", "CommitmentRegistry.json");
const receiptPath = process.argv[2] || join(repo, "backend", "data", "live-smoke-receipt.json");
const rpcUrl = process.argv[3] || "http://127.0.0.1:8546";
// Well-known public Hardhat development account #0. Local test chain only.
const LOCAL_DEV_KEY = "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80";
const ABI = [
  "function registerCommitment(bytes32 commitmentHash, string grade, string modelId)",
  "function getCommitment(bytes32 commitmentHash) view returns (tuple(bytes32 commitmentHash, string grade, string modelId, uint64 timestamp, address creator))",
  "function totalCommitments() view returns (uint256)",
];

if (!existsSync(artifactPath)) {
  console.error("Artifact missing. Run: npm --workspace contracts run compile");
  process.exit(1);
}
const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
const provider = new JsonRpcProvider(rpcUrl);
const net = await provider.getNetwork();
if (net.chainId !== 97n) {
  console.error(`Expected chainId 97 on ${rpcUrl}, got ${net.chainId}. Is the local node running with --chain-id 97?`);
  process.exit(2);
}
const wallet = new Wallet(LOCAL_DEV_KEY, provider);
const factory = new ContractFactory(artifact.abi, artifact.bytecode, wallet);
const deployed = await factory.deploy();
const deployReceipt = await deployed.deploymentTransaction().wait();
const address = await deployed.getAddress();
const registry = new Contract(address, ABI, wallet);
const tx = await registry.registerCommitment(receipt.commitment, receipt.grade, receipt.model);
const regReceipt = await tx.wait();
const rec = await registry.getCommitment(receipt.commitment);
const total = await registry.totalCommitments();

const out = {
  note: "LOCAL Hardhat EDR node (chainId 97), NOT BSC testnet",
  rpcUrl,
  chainId: Number(net.chainId),
  registryAddress: address,
  deployTxHash: deployReceipt.hash,
  registerTxHash: regReceipt.hash,
  registerBlock: regReceipt.blockNumber,
  totalCommitments: Number(total),
  onchain: {
    commitmentHash: rec.commitmentHash,
    grade: rec.grade,
    modelId: rec.modelId,
    timestamp: Number(rec.timestamp),
    creator: rec.creator,
  },
  matchesReceipt: {
    commitment: rec.commitmentHash.toLowerCase() === receipt.commitment.toLowerCase(),
    grade: rec.grade === receipt.grade,
    modelId: rec.modelId === receipt.model,
  },
};
const outFile = join(repo, "backend", "data", "local-proof.json");
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, JSON.stringify(out, null, 2) + "\n");
console.log(JSON.stringify(out, null, 2));
