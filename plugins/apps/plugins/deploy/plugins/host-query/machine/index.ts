import type { MachinePluginDefinition } from "@plugins/framework/plugins/server-core/core";

export { uploadToBoxDataDir } from "./internal/upload-to-box";
export type { BoxUploadAnswer } from "./internal/upload";

export default {
  description:
    "uploadToBoxDataDir(deploymentId, dataDir, localPath, name): copies one local file into a declared data dir of a deployment's box over scp into a root-only stage, then delivered BY the install's run user (it makes the dir and writes the file beside its name, renamed in place — root never writes in the run user's dir), with the queries' target resolution and session semaphore — or, for a stand-in server, into this instance's own dir. Answers uploaded, which of the key, the host key or SSH failed, or not-found.",
} satisfies MachinePluginDefinition;
