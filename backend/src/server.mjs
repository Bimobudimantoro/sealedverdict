// SealedVerdict backend entrypoint.
import { createApp } from "./app.mjs";
import { defaultStore } from "./store.mjs";
import { getPort, getMode, MODEL_ID, getRegistryAddress } from "./config.mjs";

const app = createApp();
const port = getPort();
app.listen(port, "127.0.0.1", () => {
  defaultStore.listCommitments();
  console.log(`SealedVerdict relay on http://127.0.0.1:${port}`);
  console.log(`Mode: ${getMode().toUpperCase()} | model: ${MODEL_ID} | registry: ${getRegistryAddress() || "NOT DEPLOYED"}`);
  if (getMode() === "mock") console.log("NEAR_AI_API_KEY not set: grades are labeled MOCK. Live TEE inference is PENDING.");
});
