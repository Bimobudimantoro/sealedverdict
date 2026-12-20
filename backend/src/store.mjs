// Tiny JSON file store for receipts and commitment registrations.
// Receipts must be stored by SealedVerdict because NEAR response records expire
// 60 minutes after the response finishes.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { DATA_DIR, RECEIPTS_DIR, COMMITMENTS_FILE } from "./config.mjs";

const HEX32 = /^0x[0-9a-fA-F]{64}$/;

export function createStore({
  receiptsDir = RECEIPTS_DIR,
  commitmentsFile = COMMITMENTS_FILE,
} = {}) {
  function ensure() {
    mkdirSync(receiptsDir, { recursive: true });
    mkdirSync(dirname(commitmentsFile), { recursive: true });
  }

  function readIndex() {
    if (!existsSync(commitmentsFile)) return {};
    try {
      return JSON.parse(readFileSync(commitmentsFile, "utf8"));
    } catch {
      return {};
    }
  }

  function writeIndex(index) {
    ensure();
    writeFileSync(commitmentsFile, JSON.stringify(index, null, 2) + "\n");
  }

  return {
    receiptsDir,
    commitmentsFile,
    saveReceipt(receipt) {
      if (!HEX32.test(receipt.commitment)) throw new Error("Invalid commitment");
      ensure();
      const file = join(receiptsDir, receipt.commitment.toLowerCase() + ".json");
      writeFileSync(file, JSON.stringify(receipt, null, 2) + "\n");
      return file;
    },
    getReceipt(commitment) {
      if (!HEX32.test(commitment || "")) return null;
      const file = join(receiptsDir, commitment.toLowerCase() + ".json");
      if (!existsSync(file)) return null;
      return JSON.parse(readFileSync(file, "utf8"));
    },
    getCommitmentRecord(commitment) {
      return readIndex()[String(commitment).toLowerCase()] || null;
    },
    upsertCommitmentRecord(record) {
      const index = readIndex();
      const key = record.commitment.toLowerCase();
      index[key] = { ...(index[key] || {}), ...record, commitment: key };
      writeIndex(index);
      return index[key];
    },
    listCommitments() {
      return Object.values(readIndex());
    },
    dataDir: DATA_DIR,
  };
}

export const defaultStore = createStore();
