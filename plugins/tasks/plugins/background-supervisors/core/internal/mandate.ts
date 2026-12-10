import { z } from "zod";
import {
  defineCapability,
  defineMandate,
} from "@plugins/tasks/plugins/orchestration/plugins/mandate/plugins/policy/core";
import { supervisorMandate } from "@plugins/tasks/plugins/mandate-presets/core";
import { LEGACY_CAPABILITY_ID, LEGACY_MANDATE_ID } from "./legacy-names";

/**
 * The mandate of a background supervisor's session root: the supervisor preset
 * (`tasks/mandate-presets`) plus the role powers ({@link backgroundSupervisor} on
 * the root). ONE named mandate for every one: which background supervisor a session works
 * for is its root task's `supervisor` field — never a second copy of it in
 * the mandate id, which could disagree with the field. A kind of supervisor
 * (`extends`), so whatever asks "is this a supervisor?" counts its sessions.
 */
export const backgroundSupervisorMandate = defineMandate({
  id: LEGACY_MANDATE_ID,
  label: "Background supervisor",
  extends: supervisorMandate,
});

/**
 * The background supervisor powers, the same for every one: list its backlog,
 * adopt a backlog task into the live session, route a task to another one, and
 * manage (edit, drop) every task the role owns — its backlog and its earlier
 * session trees (a `TaskOwnerClaim`: the role owns them). Granted to a role
 * session's root only.
 */
export const backgroundSupervisor = defineCapability<true>({
  id: LEGACY_CAPABILITY_ID,
  schema: z.literal(true),
  label: "Work a background supervisor's backlog",
});
