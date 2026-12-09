import { and, eq, inArray, isNotNull } from "drizzle-orm";
import {
  defineTrashSource,
  recordTrashEntry,
} from "@plugins/infra/plugins/trash/server";
import { db } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { conversationAttachments } from "@plugins/tasks/plugins/tasks-core/server";
import {
  attachImageRequestEndpoint,
  createImageRequestEndpoint,
  IMAGE_TRASH_SOURCE,
  imgIdKind,
  trashGeneratedImageEndpoint,
} from "../../core";
import { _imageGenImages } from "./tables";
import {
  ImageRequestRefusedError,
  assertConversationExists,
  createImageRequests,
} from "./service";
import {
  ImageBudgetExceededError,
  attachConversation,
  requestImages,
} from "./store";

/** The Studio's direct generation (D5): rows now, the images through the run jobs. */
export const handleCreateImageRequest = implement(
  createImageRequestEndpoint,
  async ({ body }) => {
    let created;
    try {
      created = await createImageRequests({
        prompt: body.prompt,
        variants: body.variants.map((v) => ({
          model: v.model ?? null,
          settings: v.settings,
        })),
        references: body.references ?? [],
        caller: { kind: "studio", conversationId: body.conversationId ?? null },
      });
    } catch (err) {
      if (err instanceof ImageRequestRefusedError) {
        throw new HttpError(400, err.message);
      }
      if (err instanceof ImageBudgetExceededError) {
        throw new HttpError(402, err.message);
      }
      throw err;
    }
    return {
      comparisonId: created.comparisonId,
      requests: created.requests.map((r) => ({
        requestId: r.requestId,
        imageIds: r.imageIds,
      })),
    };
  },
);

/** A Studio thread takes a request (D5); its ready images join the thread's attachments. */
export const handleAttachImageRequest = implement(
  attachImageRequestEndpoint,
  async ({ params, body }) => {
    try {
      await assertConversationExists(body.conversationId);
    } catch (err) {
      if (err instanceof ImageRequestRefusedError) {
        throw new HttpError(404, err.message);
      }
      throw err;
    }
    const result = await db.transaction((tx) =>
      attachConversation(tx, params.id, body.conversationId),
    );
    if (result.kind === "missing") {
      throw new HttpError(404, `no image request ${params.id}`);
    }
    if (result.kind === "taken") {
      throw new HttpError(
        409,
        `image request ${params.id} already belongs to conversation ${result.by}`,
      );
    }
    const ready = (await requestImages(db, params.id)).flatMap((i) =>
      i.attachmentId === null ? [] : [i.attachmentId],
    );
    if (ready.length > 0) {
      await conversationAttachments.add(body.conversationId, ready);
    }
    return {};
  },
);

/**
 * Moves one settled image to the trash: its flags and its ledger entry in one
 * transaction (the row locked, so a second trash of it answers `trashed:
 * false`). Nothing is deleted until the entry is purged (`imageTrashSource`).
 */
export const handleTrashGeneratedImage = implement(
  trashGeneratedImageEndpoint,
  async ({ params }) => {
    const i = _imageGenImages;
    const key = imgIdKind.key(params.id);
    return db.transaction(async (tx) => {
      const [row] = await tx
        .select({ state: i.state, prompt: i.prompt, deletedAt: i.deletedAt })
        .from(i)
        .where(eq(i.id, key))
        .for("update");
      if (!row || row.deletedAt !== null) return { trashed: false as const };
      if (row.state === "pending") {
        throw new HttpError(409, `image ${params.id} is still being generated`);
      }
      const entryId = await recordTrashEntry(tx, {
        sourceId: IMAGE_TRASH_SOURCE,
        rootEntityId: params.id,
        label: row.prompt,
      });
      await tx
        .update(i)
        .set({ deletedAt: new Date(), trashEntryId: entryId })
        .where(eq(i.id, key));
      return {
        trashed: true as const,
        sourceId: IMAGE_TRASH_SOURCE,
        entryId,
      };
    });
  },
);

/**
 * The images' trash source: restore clears the flags of the entry's image;
 * purge deletes the rows — their attachment links cascade and the orphan
 * sweep reclaims bytes nothing else (a conversation) still links. Both are
 * idempotent (an entry with no row left is a no-op).
 */
export const imageTrashSource = defineTrashSource({
  id: IMAGE_TRASH_SOURCE,
  restore: async (entry) => {
    await db
      .update(_imageGenImages)
      .set({ deletedAt: null, trashEntryId: null })
      .where(eq(_imageGenImages.trashEntryId, entry.id));
  },
  purge: async (entries) => {
    if (entries.length === 0) return;
    await db.delete(_imageGenImages).where(
      and(
        isNotNull(_imageGenImages.deletedAt),
        inArray(
          _imageGenImages.trashEntryId,
          entries.map((e) => e.id),
        ),
      ),
    );
  },
});
