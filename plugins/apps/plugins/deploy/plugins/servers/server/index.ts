import type { ServerPluginDefinition } from "@plugins/framework/plugins/server-core/core";
import { handleList } from "./internal/handle-list";
import { handleGet } from "./internal/handle-get";
import { handleCreate } from "./internal/handle-create";
import { handleUpdate } from "./internal/handle-update";
import { handleDelete } from "./internal/handle-delete";
import { handleGenerateKeypair } from "./internal/handle-generate-keypair";
import { handleImportKeypair } from "./internal/handle-import-keypair";
import {
  serversServed,
  serverSshKeyServed,
  serverSshPublicKeysServed,
} from "./internal/resources";
import {
  listServers,
  createServer,
  getServer,
  updateServer,
  deleteServer,
  generateSshKeypair,
  importSshPrivateKey,
} from "../shared/endpoints";
import { IdKinds } from "@plugins/ids/server";
import { deployServerIdKind } from "../core";

export { _deployServers } from "./internal/tables";
// The deploy key is never read: it is used through an agent run (sealed).
export { withServerDeployAgent } from "./internal/ssh-secret";
// A demo's fixture writer gives its server a real key the way Generate key does.
export { generateServerSshKey } from "./internal/store-ssh-key";
// box-access mints and reads back each server's inspect key with the same ssh-keygen calls.
export { derivePublicKey, generateEd25519Keypair } from "./internal/ssh-keygen";

export default {
  description: "Server registry for the deployment platform.",
  httpRoutes: {
    [listServers.route]: handleList,
    [createServer.route]: handleCreate,
    [getServer.route]: handleGet,
    [updateServer.route]: handleUpdate,
    [deleteServer.route]: handleDelete,
    [generateSshKeypair.route]: handleGenerateKeypair,
    [importSshPrivateKey.route]: handleImportKeypair,
  },
  contributions: [
    IdKinds.Kind({ kind: deployServerIdKind }),
    ...serversServed.declare,
    ...serverSshKeyServed.declare,
    ...serverSshPublicKeysServed.declare,
  ],
} satisfies ServerPluginDefinition;
