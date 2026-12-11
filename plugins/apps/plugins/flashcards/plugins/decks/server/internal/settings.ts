import { eq, inArray, and } from "drizzle-orm";
import { db } from "@plugins/database/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import {
  deckIdKind,
  directionProblem,
  updateDeckSettingsEndpoint,
} from "../../core";
import { cardKindOf } from "./card-kinds";
import { _flashcardsDecks, _flashcardsNodes } from "./tables";

/**
 * `updateDeckSettingsEndpoint`: the fields sent replace the deck's, after
 * checking them against the deck (its sections, its kind's faces). One
 * transaction holding the deck's row, so two tabs' changes never mix into a
 * direction neither chose.
 */
export const handleUpdateDeckSettings = implement(
  updateDeckSettingsEndpoint,
  ({ params, body }) => {
    const deckId = deckIdKind.parse(params.deckId);
    return db.transaction(async (tx) => {
      const [deck] = await tx
        .select({
          kind: _flashcardsDecks.kind,
          showFaces: _flashcardsDecks.showFaces,
          recallFaces: _flashcardsDecks.recallFaces,
        })
        .from(_flashcardsDecks)
        .where(eq(_flashcardsDecks.id, deckId))
        .for("update");
      if (deck === undefined) throw new HttpError(404, `No deck ${deckId}`);

      if (body.showFaces !== undefined || body.recallFaces !== undefined) {
        const kind = cardKindOf(deck.kind);
        if (kind === null)
          throw new HttpError(
            409,
            `no card kind "${deck.kind}" here: its faces cannot be checked`,
          );
        const faces = new Set(kind.kind.faces.map((f) => f.id));
        const direction = {
          show: body.showFaces ?? deck.showFaces,
          recall: body.recallFaces ?? deck.recallFaces,
        };
        const unknown = [...direction.show, ...direction.recall].filter(
          (f) => !faces.has(f),
        );
        if (unknown.length > 0)
          throw new HttpError(
            400,
            `no face ${unknown.join(", ")} on a ${kind.kind.label} card`,
          );
        const problem = directionProblem(direction);
        if (problem !== null)
          throw new HttpError(400, `not a direction: ${problem}`);
      }

      if (body.pickedNodeIds !== undefined && body.pickedNodeIds.length > 0) {
        const picked = [...new Set(body.pickedNodeIds)];
        const found = await tx
          .select({ id: _flashcardsNodes.id })
          .from(_flashcardsNodes)
          .where(
            and(
              eq(_flashcardsNodes.deckId, deckId),
              inArray(_flashcardsNodes.id, picked),
            ),
          );
        if (found.length !== picked.length) {
          const mine = new Set(found.map((r) => r.id));
          throw new HttpError(
            400,
            `not sections of deck ${deckId}: ${picked.filter((id) => !mine.has(id)).join(", ")}`,
          );
        }
      }

      await tx
        .update(_flashcardsDecks)
        .set({
          ...(body.pickedNodeIds !== undefined && {
            pickedNodeIds: [...new Set(body.pickedNodeIds)],
          }),
          ...(body.showFaces !== undefined && { showFaces: body.showFaces }),
          ...(body.recallFaces !== undefined && {
            recallFaces: body.recallFaces,
          }),
          ...(body.roundSize !== undefined && { roundSize: body.roundSize }),
          ...(body.lastMode !== undefined && { lastMode: body.lastMode }),
        })
        .where(eq(_flashcardsDecks.id, deckId));
    });
  },
);
