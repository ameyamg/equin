import { serveCollection } from "@plugins/network/plugins/live/server";
import {
  mainWriteGate,
  mainWriteWatch,
  privilegedApprovers,
  privilegedAudit,
  privilegedGrants,
} from "../../core";
import {
  _mainWriteGate,
  _mainWriteWatch,
  _privilegedApprovers,
  _privilegedAudit,
  _privilegedGrants,
} from "./tables";

export const mainWriteWatchServed = serveCollection(mainWriteWatch, {
  from: _mainWriteWatch,
});
export const privilegedGrantsServed = serveCollection(privilegedGrants, {
  from: _privilegedGrants,
});
export const privilegedApproversServed = serveCollection(privilegedApprovers, {
  from: _privilegedApprovers,
});
export const privilegedAuditServed = serveCollection(privilegedAudit, {
  from: _privilegedAudit,
});
export const mainWriteGateServed = serveCollection(mainWriteGate, {
  from: _mainWriteGate,
});
