import { db } from "@plugins/database/server";
import { implement } from "@plugins/infra/plugins/endpoints/server";
import { deckIdKind } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import {
  answerCardEndpoint,
  finishRoundEndpoint,
  roundIdKind,
  startRoundEndpoint,
} from "../../core";
import { answerCard, finishRound, startRound } from "./rounds";

export const handleStartRound = implement(
  startRoundEndpoint,
  ({ params, body }) =>
    startRound(db, deckIdKind.parse(params.deckId), body.mode, body.size),
);

export const handleAnswerCard = implement(
  answerCardEndpoint,
  ({ params, body }) => answerCard(db, roundIdKind.parse(params.roundId), body),
);

export const handleFinishRound = implement(finishRoundEndpoint, ({ params }) =>
  finishRound(db, roundIdKind.parse(params.roundId)),
);
