import {
  sinkHandler,
  type ServerPluginDefinition,
} from "@plugins/framework/plugins/server-core/core";
import { db } from "@plugins/database/server";
import { mainWriteAuthority } from "@plugins/infra/plugins/endpoints/core";
import { Trigger } from "@plugins/infra/plugins/events/server";
import { IdKinds } from "@plugins/ids/server";
import { conversationStatusChanged } from "@plugins/tasks/plugins/tasks-core/server";
import {
  readAccountWindows,
  recordAccountWrite,
  bootstrapApprover,
  changeApprovers,
  privilegedAuditIdKind,
  privilegedGrantIdKind,
  setMainWriteEnforce,
} from "../core";
import { recordMainWriteDetached } from "./internal/record";
import { decideMainWrite } from "./internal/grants";
import { approversChanged, grantClosed } from "./internal/tables-events";
import {
  mainWriteGateServed,
  mainWriteWatchServed,
  privilegedApproversServed,
  privilegedAuditServed,
  privilegedGrantsServed,
} from "./internal/resources";
import {
  handleBootstrapApprover,
  handleChangeApprovers,
  handleSetEnforce,
} from "./internal/handlers";
import {
  releaseAccountWriteTool,
  releaseMainWriteTool,
  requestAccountWriteTool,
  requestMainWriteTool,
} from "./internal/mcp-tools";
import {
  handleReadAccountWindows,
  handleRecordAccountWrite,
} from "./internal/account-windows";
import {
  approverChangesRetention,
  auditRetention,
  closeOnSessionEndJob,
  expireWindowJob,
  watchRetention,
} from "./internal/jobs";

export { expireWindowJob } from "./internal/jobs";
export {
  readGrant,
  closeGrant,
  closeConversationGrants,
  requestGrant,
  readBoxWindow,
  grantSubject,
  type GrantAsk,
  type GrantRecord,
  type RequestOutcome,
} from "./internal/grants";
export { notifyGrantRequested } from "./internal/mcp-tools";
export {
  listApprovers,
  listDeliverableApproverChanges,
  type DeliverableApproverChange,
} from "./internal/approvers";
export {
  approversChanged,
  grantClosed,
  type ApproversChangedPayload,
  type GrantClosedPayload,
} from "./internal/tables-events";
export {
  approveGrant,
  denyGrant,
  ApprovalRefused,
  type ApprovePorts,
  type OpenedWindow,
} from "./internal/approve";
export { refusedAs409 } from "./internal/handlers";
export { requireUserBrowser } from "./internal/user-browser";
export { expectedSite } from "./internal/site";
export {
  announceAccountWindow,
  announceAccountWindows,
} from "./internal/announce";

export default {
  description:
    "Main's write gate, the authority (phase 2): decides every owner-only write on main no browser of the user's sent — allowed with an open window's token (x-equin-grant; counted and audited), else listed in main_write_watch and, once the user switched the gate to enforce (main_write_gate, off by default), refused. The privileged-access primitive: approver passkeys (privileged_approvers: the first trusted on first use, every later change an approvers.change statement signed by an existing primary or recovery passkey), grants (privileged_grants: the request_main_write / release_main_write MCP tools, and request_account_write / release_account_write — live writes to one of the user's real accounts from one agent checkout, each write asked of main by central (POST …/account-writes) and counted and audited before central hands that checkout the account's own token; main announces every change to the checkout's backend (…/account-windows/changed), whose machine half serves its banner's value; a window closes on hand-back, the conversation closing, its time running out or the user's Close now) and the audit (privileged_audit), each served live; the switch and approver endpoints answer only the user's own browser.",
  contributions: [
    ...mainWriteWatchServed.declare,
    ...privilegedGrantsServed.declare,
    ...privilegedApproversServed.declare,
    ...privilegedAuditServed.declare,
    ...mainWriteGateServed.declare,
    IdKinds.Kind({ kind: privilegedGrantIdKind }),
    IdKinds.Kind({ kind: privilegedAuditIdKind }),
    Trigger({
      on: conversationStatusChanged,
      do: closeOnSessionEndJob,
      with: {},
      oneShot: false,
    }),
  ],
  register: [
    grantClosed,
    approversChanged,
    requestMainWriteTool,
    releaseMainWriteTool,
    requestAccountWriteTool,
    releaseAccountWriteTool,
    expireWindowJob,
    closeOnSessionEndJob,
    watchRetention,
    auditRetention,
    approverChangesRetention,
  ],
  httpRoutes: {
    [bootstrapApprover.route]: handleBootstrapApprover,
    [changeApprovers.route]: handleChangeApprovers,
    [setMainWriteEnforce.route]: handleSetEnforce,
    [recordAccountWrite.route]: handleRecordAccountWrite,
    [readAccountWindows.route]: handleReadAccountWindows,
  },
  // Attached by the framework in every boot mode: with none attached the gate
  // refuses (fails closed).
  sinkHandlers: [
    sinkHandler(
      mainWriteAuthority,
      () => (ask) => decideMainWrite(db, ask, recordMainWriteDetached),
    ),
  ],
} satisfies ServerPluginDefinition;
