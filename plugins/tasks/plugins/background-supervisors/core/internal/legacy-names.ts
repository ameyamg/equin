/**
 * Names from when background supervisors were called "background supervisors",
 * still written somewhere a rename would orphan (a DB column, a queue row, a
 * saved user setting, a persisted record of what an agent was sent). Each is
 * defined once here; the code, the UI and every agent-facing text say
 * "background supervisor". Listed in this plugin's CLAUDE.md (## Names).
 */

/** legacy id, stored — kept on purpose: the id prefix of every background supervisor (`srole-…`). */
export const LEGACY_ID_PREFIX = "srole";

/** legacy id, stored — kept on purpose: the mandate id in `tasks.mandate_ref` of every session root. */
export const LEGACY_MANDATE_ID = "supervisor-role";

/** legacy id, stored — kept on purpose: the capability id, granted by the legacy mandate id above. */
export const LEGACY_CAPABILITY_ID = "supervisor-roles.role";

/** legacy id, stored — kept on purpose: the system-prompt section id, recorded per conversation by the change notice. */
export const LEGACY_LISTING_SECTION_ID = "supervisor-roles";

/** legacy id, stored — kept on purpose: the icon job's name (queued job rows). */
export const LEGACY_ICON_JOB_NAME = "supervisor-roles.icon";

/** legacy id, stored — kept on purpose: the Haiku call's usage-ledger source name. */
export const LEGACY_ICON_CALL_SOURCE = "supervisor-role-icon";

/** legacy id, stored — kept on purpose: the listing-notice job's name (queued job rows). */
export const LEGACY_LISTING_NOTICE_JOB_NAME = "supervisor-roles.listing-notice";

/** legacy id, stored — kept on purpose: the saved-icon source id. */
export const LEGACY_ICONS_SOURCE_ID = "supervisor-roles.icons";

/** legacy id, stored — kept on purpose: trigger-event names; each names its `<name>_triggers` table. */
export const LEGACY_TRIGGER_EVENT_NAMES = {
  iconStale: "supervisorRoles.iconStale",
  backlogArrived: "supervisorRoles.backlogArrived",
  listingChanged: "supervisorRoles.listingChanged",
} as const;

/** legacy id, stored — kept on purpose: kept-work field ids of the pane's editors (saved drafts). */
export const LEGACY_KEEP_FIELDS = {
  name: "supervisor-roles.name",
  description: "supervisor-roles.description",
  prompt: "supervisor-roles.prompt",
  sharedPrompt: "supervisor-roles.shared-prompt",
  decisionsPrompt: "supervisor-roles.decisions-prompt",
  roleSessionPrompt: "supervisor-roles.role-session-prompt",
  rolesPrompt: "supervisor-roles.roles-prompt",
} as const;

/** legacy id, stored — kept on purpose: prompt-editor namespaces (their saved history). */
export const LEGACY_PROMPT_NAMESPACES = {
  rolePrompt: "supervisor-role-prompt",
  roleSessionPrompt: "supervisor-role-session-prompt",
  rolesPrompt: "supervisor-roles-prompt",
} as const;
