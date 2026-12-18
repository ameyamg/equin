import { prototypesFiles } from "@plugins/apps/plugins/prototypes/server";
import { PrototypeKeptScans } from "./kept-scans-store";
import { PrototypeRecords } from "./records";

/**
 * The server's records of the prototypes tree (`records.ts`), over the app's
 * file root — moved by the watcher (`watcher.ts`), read by the list, their
 * scans kept across restarts by the host's `PrototypeKeptScans` (read when
 * used: a host service answers only once the graph booted).
 */
export const prototypeRecords = new PrototypeRecords(prototypesFiles, {
  read: () => PrototypeKeptScans.get().read(),
  write: (encoded) => PrototypeKeptScans.get().write(encoded),
});
