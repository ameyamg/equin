import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  _tasks,
  taskAttachments,
  updateTask,
} from "@plugins/tasks/plugins/tasks-core/server";
import { extractAttachmentIds } from "@plugins/primitives/plugins/text-editor/plugins/paste-images/core";
import { implement, HttpError } from "@plugins/infra/plugins/endpoints/server";
import { missingPersonWord } from "@plugins/tasks/plugins/task-request/core";
import { recordDescriptionWords } from "@plugins/tasks/plugins/task-request/server";
import { updateTask as updateTaskEndpoint } from "../../core";

export const handleUpdate = implement(
  updateTaskEndpoint,
  async ({ params, body }) => {
    const { personWords, ...patch } = body;
    // Typed words name parts of the description they come with: refused
    // before anything is written when there is none, or it does not hold them.
    if (personWords !== undefined) {
      if (typeof patch.description !== "string")
        throw new HttpError(
          400,
          "personWords needs the description they are part of",
        );
      const missing = missingPersonWord(patch.description, personWords);
      if (missing !== null)
        throw new HttpError(
          400,
          `personWords ${JSON.stringify(missing)} is not part of the description`,
        );
    }
    const savesDescription =
      typeof patch.description === "string" || patch.description === null;

    let row;
    try {
      // One transaction, the task row locked first: the description it
      // replaces is read as it stood, and two saves record in their order.
      row = await db.transaction(async (tx) => {
        const [before] = savesDescription
          ? await tx
              .select({ description: _tasks.description })
              .from(_tasks)
              .where(eq(_tasks.id, params.id))
              .for("update")
          : [];
        const updated = await updateTask(params.id, patch, tx);
        // The description as a person saved it — credited only when what it
        // replaced was theirs too; saved without typed words (any other
        // writer), no longer one a person typed.
        if (updated && before && savesDescription)
          await recordDescriptionWords(
            params.id,
            {
              description: patch.description ?? "",
              parts: personWords,
              previous: before.description,
            },
            tx,
          );
        return updated;
      });
    } catch (err) {
      throw new HttpError(
        400,
        err instanceof Error ? err.message : "Bad request",
      );
    }
    if (!row) throw new HttpError(404, "Not found");

    // Description is the only text column that can carry attachment refs today.
    // Reconcile the task's link rows against the ids referenced in the new
    // description; the orphan sweep collects any attachment that loses its last
    // link.
    if (savesDescription) {
      const ids = patch.description
        ? extractAttachmentIds(patch.description)
        : [];
      await taskAttachments.set(params.id, ids);
    }
    return row;
  },
);
