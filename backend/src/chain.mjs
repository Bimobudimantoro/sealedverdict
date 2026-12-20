// BNB Smart Chain testnet (chainId 97) access for CommitmentRegistry.
// Read needs no key. Write uses an optional testnet relayer key; without it the
// caller gets unsigned transaction data to submit from their own wallet.
// Mainnet is refused in code: everything here targets chainId 97 only.
import { JsonRpcProvider, Contract, Interface, Wallet, keccak256, toUtf8Bytes } from "ethers";
import { BSC_TESTNET_CHAIN_ID, getRpcUrl, getRegistryAddress, getRelayerKey, MODEL_ID } from "./config.mjs";

export const REGISTRY_ABI = [
  "function registerCommitment(bytes32 commitmentHash, string grade, string modelId)",
  "function getCommitment(bytes32 commitmentHash) view returns (tuple(bytes32 commitmentHash, string grade, string modelId, uint64 timestamp, address creator))",
  "function isRegistered(bytes32 commitmentHash) view returns (bool)",
  "function totalCommitments() view returns (uint256)",
  "event CommitmentRegistered(bytes32 indexed commitmentHash, address indexed creator, string grade, string modelId, uint64 timestamp)",
];

const iface = new Interface(REGISTRY_ABI);
const GRADES = ["A", "B", "C", "D"];
// Free testnet RPCs occasionally answer "txpool is full" or time out; try them in order.
export const PUBLIC_TESTNET_RPCS = [
  "https://bsc-testnet-rpc.publicnode.com",
  "https://bsc-testnet.drpc.org",
  "https://97.rpc.thirdweb.com",
];
const TRANSIENT = /txpool|nonce|replacement|underpriced|timeout|timed out|fetch failed|ECONN|503|502|429|coalesce|too many requests|busy/i;

function shortError(err) {
  return String(err?.shortMessage || err?.info?.error?.message || err?.error?.message || err?.message || "RPC error")
    .replace(/\s+/g, " ")
    .slice(0, 180);
}

export function rpcCandidates(env = process.env) {
  const first = getRpcUrl(env);
  const list = env.BSC_TESTNET_RPC_URL ? [first] : [...PUBLIC_TESTNET_RPCS];
  for (const url of PUBLIC_TESTNET_RPCS) if (!list.includes(url)) list.push(url);
  return list;
}

export function encodeRegisterCall(commitment, grade, modelId) {
  return iface.encodeFunctionData("registerCommitment", [commitment, grade, modelId]);
}

export function buildRegisterTx({ commitment, grade, modelId, registryAddress, chainId = BSC_TESTNET_CHAIN_ID }) {
  if (!registryAddress) return null;
  return {
    chainId,
    to: registryAddress,
    data: encodeRegisterCall(commitment, grade, modelId),
    value: "0",
  };
}

// Read a commitment from the registry with a plain eth_call. Never throws.
// Tries every configured RPC until one answers or the hash is known absent.
export async function readOnchainCommitment(commitment, { rpcUrl, registryAddress } = {}) {
  const address = registryAddress ?? getRegistryAddress();
  if (!address) return { found: false, reason: "REGISTRY_NOT_DEPLOYED" };
  const candidates = rpcUrl ? [rpcUrl] : rpcCandidates();
  let lastDetail = "RPC error";
  for (const url of candidates) {
    try {
      const provider = new JsonRpcProvider(url, BSC_TESTNET_CHAIN_ID, { staticNetwork: true });
      const registry = new Contract(address, REGISTRY_ABI, provider);
      const call = registry.getCommitment(commitment);
      // Bounded wait: a slow RPC must not hang verification.
      const timeout = new Promise((_, reject) => setTimeout(() => reject(new Error("RPC timeout")), 8000));
      const rec = await Promise.race([call, timeout]);
      return {
        found: true,
        chainId: BSC_TESTNET_CHAIN_ID,
        registryAddress: address,
        commitmentHash: rec.commitmentHash,
        grade: rec.grade,
        modelId: rec.modelId,
        timestamp: Number(rec.timestamp),
        creator: rec.creator,
        explorer: `https://testnet.bscscan.com/address/${address}`,
        rpcUrl: url,
      };
    } catch (err) {
      const msg = shortError(err);
      // Unknown hash reverts on the contract; treat as not registered everywhere.
      if (/revert|CALL_EXCEPTION|InvalidCommitmentHash/i.test(msg)) {
        return { found: false, reason: "NOT_REGISTERED", detail: msg };
      }
      lastDetail = `${url}: ${msg}`;
    }
  }
  return { found: false, reason: "RPC_ERROR", detail: lastDetail };
}

// Register on BSC testnet. Only chainId 97 is accepted.
// Retries across public RPCs on transient failures (e.g. "txpool is full").
export async function registerOnchain({ commitment, grade, modelId, env = process.env } = {}) {
  if (!GRADES.includes(grade)) throw Object.assign(new Error("Invalid grade"), { status: 400 });
  const registryAddress = getRegistryAddress(env);
  const chainId = BSC_TESTNET_CHAIN_ID;
  const tx = buildRegisterTx({ commitment, grade, modelId: modelId || MODEL_ID, registryAddress, chainId });
  if (!registryAddress) {
    return { status: "PENDING_DEPLOYMENT", detail: "CommitmentRegistry address unknown. Deploy to BSC testnet first.", tx: null };
  }
  const relayerKey = getRelayerKey(env);
  if (!relayerKey) {
    return { status: "PENDING_RELAYER", detail: "No testnet relayer key. Submit the unsigned tx from your own wallet.", tx };
  }

  let lastError = "RPC unavailable";
  for (const url of rpcCandidates(env)) {
    try {
      const provider = new JsonRpcProvider(url, chainId, { staticNetwork: true });
      const net = await provider.getNetwork();
      if (net.chainId !== BigInt(chainId)) throw new Error(`RPC chainId ${net.chainId}, expected ${chainId}`);
      const wallet = new Wallet(relayerKey, provider);
      const registry = new Contract(registryAddress, REGISTRY_ABI, wallet);

      // If a previous attempt landed, report it as registered instead of sending twice.
      if (await registry.isRegistered(commitment)) {
        const rec = await registry.getCommitment(commitment);
        return {
          status: "REGISTERED",
          alreadyOnchain: true,
          txHash: null,
          blockNumber: null,
          gasUsed: null,
          effectiveGasPriceWei: null,
          creator: rec.creator,
          eventFound: false,
          chainId,
          registryAddress,
          rpcUrl: url,
          explorer: `https://testnet.bscscan.com/address/${registryAddress}`,
        };
      }

      const gasLimit = (await registry.registerCommitment.estimateGas(commitment, grade, modelId || MODEL_ID)) * 12n / 10n;
      // Pin a legacy gas price instead of ethers fee discovery: free BSC testnet
      // RPCs often disagree on EIP-1559 fee fields ("consistent fee data").
      const sent = await registry.registerCommitment(commitment, grade, modelId || MODEL_ID, {
        gasLimit,
        gasPrice: 1_000_000_000n,
      });
      let receipt;
      try {
        receipt = await sent.wait(1, 90_000);
      } catch (waitErr) {
        // The transaction may still land; check before failing.
        if (await registry.isRegistered(commitment).catch(() => false)) {
          return {
            status: "REGISTERED",
            txHash: sent.hash,
            blockNumber: null,
            gasUsed: null,
            effectiveGasPriceWei: null,
            creator: new Wallet(relayerKey).address,
            eventFound: false,
            chainId,
            registryAddress,
            rpcUrl: url,
            explorer: `https://testnet.bscscan.com/tx/${sent.hash}`,
          };
        }
        throw waitErr;
      }
      let creator = wallet.address;
      let eventFound = false;
      for (const log of receipt.logs || []) {
        try {
          const parsed = iface.parseLog(log);
          if (parsed?.name === "CommitmentRegistered") {
            eventFound = true;
            creator = parsed.args.creator;
          }
        } catch {
          // unrelated log
        }
      }
      return {
        status: "REGISTERED",
        txHash: receipt.hash,
        blockNumber: receipt.blockNumber,
        gasUsed: receipt.gasUsed?.toString() ?? null,
        effectiveGasPriceWei: receipt.gasPrice?.toString() ?? null,
        creator,
        eventFound,
        chainId,
        registryAddress,
        rpcUrl: url,
        explorer: `https://testnet.bscscan.com/tx/${receipt.hash}`,
      };
    } catch (err) {
      lastError = shortError(err);
      if (!TRANSIENT.test(lastError)) break;
    }
  }
  throw Object.assign(new Error(`BNB testnet write failed: ${lastError}. Try again in a few seconds.`), {
    status: 503,
    code: "CHAIN_WRITE_FAILED",
  });
}

// keccak256 of a UTF-8 string, used only for local smoke checks.
export function topicFor(text) {
  return keccak256(toUtf8Bytes(text));
}
