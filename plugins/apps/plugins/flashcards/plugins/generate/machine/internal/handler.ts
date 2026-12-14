import { eq } from "drizzle-orm";
import { db } from "@plugins/database/server";
import {
  _flashcardsDecks,
  _flashcardsNodes,
  generatorOf,
} from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import { nodeIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { HttpError } from "@plugins/infra/plugins/endpoints/core";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { generateMoreEndpoint } from "../../core";
import { generateMoreJob, markRunning } from "./job";

export const handleGenerateMore = implementMachine(
  generateMoreEndpoint,
  async ({ params }) => {
    const nodeId = nodeIdKind.parse(params.nodeId);
    const [node] = await db
      .select({
        deckId: _flashcardsNodes.deckId,
        notes: _flashcardsNodes.notes,
        fields: _flashcardsDecks.fields,
      })
      .from(_flashcardsNodes)
      .innerJoin(
        _flashcardsDecks,
        eq(_flashcardsDecks.id, _flashcardsNodes.deckId),
      )
      .where(eq(_flashcardsNodes.id, nodeId));
    if (node === undefined) throw new HttpError(404, `No section ${nodeId}`);
    if (node.notes === null)
      throw new HttpError(
        400,
        "This section has no notes to write cards from: only a lesson does.",
      );
    const by = node.fields.generate?.by;
    if (by === undefined)
      throw new HttpError(400, "This deck writes no cards of its own.");
    if (generatorOf(by) === null)
      throw new HttpError(400, `No generator ${by} here.`);
    if ((await generateMoreJob.inFlight([nodeId])).has(nodeId))
      return { kind: "running" as const };
    await markRunning(nodeId, node.deckId);
    await generateMoreJob.enqueue({ nodeId });
    return { kind: "started" as const };
  },
);
