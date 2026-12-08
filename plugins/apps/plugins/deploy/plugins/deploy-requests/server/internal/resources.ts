import { serveCollection } from "@plugins/network/plugins/live/server";
import { autoUpdates, deployRequests } from "../../core";
import { _deployRequests, autoUpdate } from "./tables";

// Every request field is a column of `deploy_requests` by name; the change
// feed drives it — a filing, a drain's settlement or a cascade-delete.
export const deployRequestsServed = serveCollection(deployRequests, {
  from: _deployRequests,
});

// Served from the extension handle: the projection is its columns, the id its key.
export const autoUpdatesServed = serveCollection(autoUpdates, {
  from: autoUpdate,
});
