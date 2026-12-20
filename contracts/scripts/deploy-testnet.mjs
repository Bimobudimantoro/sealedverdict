// Deploy CommitmentRegistry to BNB Smart Chain TESTNET (chainId 97) only.
// Usage (from repo root):
//   set BNB_TESTNET_PRIVATE_KEY=0x...   (never commit it)
//   optional: BSC_TESTNET_RPC_URL, BSCSCAN_API_KEY
//   npm run deploy:testnet
// No mainnet. No real funds. The script refuses any chain other than 97.
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { JsonRpcProvider, Wallet, ContractFactory } from "ethers";

const here = dirname(fileURLToPath(import.meta.url));
const contractsDir = join(here, "..");
const artifactPath = join(contractsDir, "artifacts", "contracts", "CommitmentRegistry.sol", "CommitmentRegistry.json");

const TESTNET_CHAIN_ID = 97n;
const DEFAULT_RPC = "https://bsc-testnet-rpc.publicnode.com";

if (!existsSync(artifactPath)) {
  console.error("Artifact missing. Run: npm --workspace contracts run compile");
  process.exit(1);
}

const privateKey = process.env.BNB_TESTNET_PRIVATE_KEY;
if (!privateKey) {
  console.error("PENDING: BNB_TESTNET_PRIVATE_KEY not set. Nothing deployed. No key printed.");
  process.exit(2);
}

const rpcUrl = process.env.BSC_TESTNET_RPC_URL || DEFAULT_RPC;
const provider = new JsonRpcProvider(rpcUrl);
const net = await provider.getNetwork();
if (net.chainId !== TESTNET_CHAIN_ID) {
  console.error(`Refusing to deploy: chainId is ${net.chainId}, expected ${TESTNET_CHAIN_ID} (BSC testnet).`);
  process.exit(3);
}

const wallet = new Wallet(privateKey, provider);
const artifact = JSON.parse(readFileSync(artifactPath, "utf8"));
const factory = new ContractFactory(artifact.abi, artifact.bytecode, wallet);

console.log(`Deploying CommitmentRegistry to BSC testnet (chainId ${net.chainId}) from ${wallet.address} ...`);
const contract = await factory.deploy();
const receipt = await contract.deploymentTransaction().wait();
const address = await contract.getAddress();

const record = {
  chainId: Number(net.chainId),
  network: "bsc-testnet",
  contract: "CommitmentRegistry",
  address,
  deployer: wallet.address,
  transactionHash: receipt.hash,
  blockNumber: receipt.blockNumber,
  gasUsed: receipt.gasUsed?.toString() ?? null,
  effectiveGasPriceWei: receipt.gasPrice?.toString() ?? null,
  deployedAt: new Date().toISOString(),
};
const outDir = join(contractsDir, "deployments");
mkdirSync(outDir, { recursive: true });
const outFile = join(outDir, "bsc-testnet.json");
writeFileSync(outFile, JSON.stringify(record, null, 2) + "\n");
console.log("Deployed:", address);
console.log("Tx hash:", receipt.hash);
console.log("Block:", receipt.blockNumber, "gasUsed:", receipt.gasUsed?.toString(), "effectiveGasPriceWei:", receipt.gasPrice?.toString());
console.log("Saved:", outFile);
console.log(`Explorer: https://testnet.bscscan.com/address/${address}`);
