import { serveCollection } from "@plugins/network/plugins/live/server";
import { healthAcknowledgements } from "../../core";
import { healthAcknowledgementEntity } from "./tables";

// Every row field binds to its column by name; the table holds at most one
// row per health row.
export const healthAcknowledgementsServed = serveCollection(
  healthAcknowledgements,
  { from: healthAcknowledgementEntity },
);
