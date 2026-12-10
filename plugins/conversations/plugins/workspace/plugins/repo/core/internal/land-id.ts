import { defineIdKind, type IdOf } from "@plugins/ids/core";

/**
 * One land: an agent's `land` call, run as its own supervised run
 * (`workspace.repo-land`) — the id the tool answers with while the land still
 * runs, and the one the agent passes back to wait on it again.
 */
export const repoLandIdKind = defineIdKind({ prefix: "land", label: "Land" });
export type RepoLandId = IdOf<typeof repoLandIdKind>;
