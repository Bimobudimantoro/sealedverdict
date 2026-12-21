// SealedVerdict backend entrypoint.
import { createApp } from "./app.mjs";
import { defaultStore } from "./store.mjs";
import { getPort, getHost, getMode, MODEL_ID, getRegistryAddress } from "./config.mjs";

const app = createApp();
const port = getPort();
const host = getHost();
app.listen(port, host, () => {
  defaultStore.listCommitments();
  console.log(`SealedVerdict relay listening on host ${host} port ${port} (http://${host}:${port})`);
  console.log(`Mode: ${getMode().toUpperCase()} | model: ${MODEL_ID} | registry: ${getRegistryAddress() || "NOT DEPLOYED"}`);
  if (getMode() === "mock") console.log("NEAR_AI_API_KEY not set: grades are labeled MOCK. Live TEE inference is PENDING.");
});
