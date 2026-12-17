import { eq, sql } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { _conversationSections } from "@plugins/conversations/plugins/conversations-view/plugins/queue/server";
import type { ConversationSectionId } from "@plugins/conversations/plugins/conversations-view/plugins/queue/core";
import {
  createBackgroundSupervisor,
  deleteBackgroundSupervisor,
  publishBackgroundSupervisorListing,
  setTaskSupervisor,
  updateBackgroundSupervisor,
} from "../../core";
import { _backgroundSupervisors } from "./tables";
import {
  backgroundSupervisorIconStale,
  backgroundSupervisorsListingChanged,
} from "./tables-events";
import {
  createRole,
  deleteRoleReleasing,
  getBackgroundSupervisor,
  parseRoleWorkspace,
  routeRefusal,
  setTaskBackgroundSupervisor,
} from "./roles";

async function assertNameFree(name: string, exceptId?: string): Promise<void> {
  const [row] = await db
    .select({ id: _backgroundSupervisors.id })
    .from(_backgroundSupervisors)
    .where(sql`lower(${_backgroundSupervisors.name}) = lower(${name})`)
    .limit(1);
  if (row && row.id !== exceptId)
    throw new HttpError(
      400,
      `A background supervisor is already named "${name}".`,
    );
}

async function assertSectionExists(id: ConversationSectionId): Promise<void> {
  const [row] = await db
    .select({ id: _conversationSections.id })
    .from(_conversationSections)
    .where(eq(_conversationSections.id, id))
    .limit(1);
  if (!row) throw new HttpError(400, `No queue section "${id}".`);
}

export const handleCreateBackgroundSupervisor = implement(
  createBackgroundSupervisor,
  async ({ body }) => {
    const created = await createRole(body);
    if (!created.ok) throw new HttpError(400, created.message);
    return { id: created.id };
  },
);

export const handleUpdateBackgroundSupervisor = implement(
  updateBackgroundSupervisor,
  async ({ params, body }) => {
    const role = await getBackgroundSupervisor(params.id);
    if (!role)
      throw new HttpError(404, `No background supervisor "${params.id}".`);
    if (body.name !== undefined) await assertNameFree(body.name, role.id);
    if (body.section != null) await assertSectionExists(body.section);
    let workspace = body.workspace;
    if (workspace != null) {
      const parsed = parseRoleWorkspace(workspace);
      if (!parsed.ok) throw new HttpError(400, parsed.message);
      workspace = parsed.spec;
    }
    const iconByUser =
      body.icon === undefined ? role.iconByUser : body.icon !== null;
    const textChanged =
      (body.name !== undefined && body.name !== role.name) ||
      (body.description !== undefined && body.description !== role.description);
    // An auto icon is re-picked when what it was picked from changed, or
    // when a person hands the icon back (`icon: null`).
    const repick = !iconByUser && (textChanged || body.icon === null);
    await db.transaction(async (tx) => {
      await tx
        .update(_backgroundSupervisors)
        .set({
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.description !== undefined
            ? { description: body.description }
            : {}),
          ...(body.prompt !== undefined ? { prompt: body.prompt } : {}),
          ...(body.listed !== undefined ? { listed: body.listed } : {}),
          ...(body.icon !== undefined ? { icon: body.icon, iconByUser } : {}),
          ...(body.section !== undefined ? { section: body.section } : {}),
          ...(workspace !== undefined ? { workspace } : {}),
        })
        .where(eq(_backgroundSupervisors.id, role.id));
      if (repick)
        await backgroundSupervisorIconStale.emit({ roleId: role.id }, { tx });
      // Only listing or unlisting is a listing change here. A name or
      // description write is an autosave of text still being typed: its
      // change is announced once the edit is committed
      // (`publishBackgroundSupervisorListing`), so agents never get a draft.
      if (body.listed !== undefined && body.listed !== role.listed)
        await backgroundSupervisorsListingChanged.emit(
          { roleId: role.id },
          { tx },
        );
    });
  },
);

export const handlePublishBackgroundSupervisorListing = implement(
  publishBackgroundSupervisorListing,
  async ({ params }) => {
    const role = await getBackgroundSupervisor(params.id);
    if (!role)
      throw new HttpError(404, `No background supervisor "${params.id}".`);
    // An unlisted role is in no agent's section; the job sends only to agents
    // whose rendered section changed, so a commit that changed nothing is quiet.
    if (role.listed)
      await backgroundSupervisorsListingChanged.emit({ roleId: role.id });
  },
);

export const handleDeleteBackgroundSupervisor = implement(
  deleteBackgroundSupervisor,
  async ({ params }) => {
    const role = await getBackgroundSupervisor(params.id);
    if (!role)
      throw new HttpError(404, `No background supervisor "${params.id}".`);
    const refusal = await db.transaction(async (tx) => {
      const refused = await deleteRoleReleasing(role.id, tx);
      if (refused === null && role.listed)
        await backgroundSupervisorsListingChanged.emit(
          { roleId: role.id },
          { tx },
        );
      return refused;
    });
    if (refusal?.kind === "live-session")
      throw new HttpError(
        409,
        `"${role.name}" has a live session (${refusal.taskId}): end it first.`,
      );
    if (refusal?.kind === "backlog")
      throw new HttpError(
        409,
        `"${role.name}" still has ${refusal.count} task(s) in its backlog: route them to another background supervisor first.`,
      );
  },
);

export const handleSetTaskSupervisor = implement(
  setTaskSupervisor,
  async ({ params, body }) => {
    const refusal = await routeRefusal(params.taskId);
    if (refusal?.kind === "not-found")
      throw new HttpError(404, `No task "${params.taskId}".`);
    if (refusal?.kind === "session-root")
      throw new HttpError(
        409,
        `${params.taskId} is a background supervisor session's root: its background supervisor is what the session works for, so it cannot change.`,
      );
    if (refusal?.kind === "in-session")
      throw new HttpError(
        409,
        `${params.taskId} sits in the background supervisor session rooted at ${refusal.rootTaskId}: it belongs to that session, so its background supervisor cannot change.`,
      );
    if (refusal?.kind === "has-run")
      throw new HttpError(
        409,
        `${params.taskId} is ${refusal.status}: a backlog holds only tasks no agent has run, so its background supervisor cannot change.`,
      );
    if (
      body.supervisor !== null &&
      (await getBackgroundSupervisor(body.supervisor)) === null
    )
      throw new HttpError(
        400,
        `No background supervisor "${body.supervisor}".`,
      );
    await setTaskBackgroundSupervisor(params.taskId, body.supervisor);
  },
);
