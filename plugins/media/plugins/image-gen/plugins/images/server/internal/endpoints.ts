import { and, eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { conversationAttachments } from "@plugins/tasks/plugins/tasks-core/server";
import {
  attachImageRequestEndpoint,
  createImageRequestEndpoint,
  deleteGeneratedImageEndpoint,
  imgIdKind,
} from "../../core";
import { _imageGenImages } from "./tables";
import {
  ImageRequestRefusedError,
  assertConversationExists,
  createImageRequest,
} from "./service";
import {
  ImageBudgetExceededError,
  attachConversation,
  requestImages,
} from "./store";

/** The Studio's direct generation (D5): rows now, the images through the run job. */
export const handleCreateImageRequest = implement(
  createImageRequestEndpoint,
  async ({ body }) => {
    let created;
    try {
      created = await createImageRequest({
        prompt: body.prompt,
        model: body.model ?? null,
        settings: body.settings,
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
    return { requestId: created.requestId, imageIds: created.imageIds };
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

/** Deletes one settled image: its link cascades, the sweep reclaims unowned bytes. */
export const handleDeleteGeneratedImage = implement(
  deleteGeneratedImageEndpoint,
  async ({ params }) => {
    const i = _imageGenImages;
    const key = imgIdKind.key(params.id);
    const [row] = await db
      .select({ state: i.state })
      .from(i)
      .where(eq(i.id, key));
    if (!row) throw new HttpError(404, `no generated image ${params.id}`);
    if (row.state === "pending") {
      throw new HttpError(409, `image ${params.id} is still being generated`);
    }
    await db.delete(i).where(and(eq(i.id, key), eq(i.state, row.state)));
    return {};
  },
);
