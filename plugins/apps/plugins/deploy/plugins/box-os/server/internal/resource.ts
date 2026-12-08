import { serveCollection } from "@plugins/network/plugins/live/server";
import { boxOsRows } from "../../core";
import { boxOs } from "./tables";

// Served from the extension handle: the projection is its columns, the id its key `serverId`.
export const boxOsRowsServed = serveCollection(boxOsRows, { from: boxOs });
