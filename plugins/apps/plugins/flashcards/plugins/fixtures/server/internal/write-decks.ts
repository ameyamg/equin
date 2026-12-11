import { db } from "@plugins/database/server";
import { importDeck } from "@plugins/apps/plugins/flashcards/plugins/decks/server";
import {
  answerCardEndpoint,
  roundState,
  startRoundEndpoint,
} from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { loadRoundView } from "@plugins/apps/plugins/flashcards/plugins/memory/server";
import {
  readEndpointResponse,
  sendEndpointRequest,
} from "@plugins/infra/plugins/endpoints/core";
import type {
  FlashcardsFixture,
  FlashcardsFixtureDeck,
  FlashcardsFixtureRound,
} from "../../core";

/** The host the rounds are played on: its router, as a page's request reaches it. */
export interface FixtureHost {
  request(req: Request): Promise<Response>;
}

/**
 * The most answers one fixture round may take: every card answered wrong
 * every time never empties the queue, and a fixture that does so is a bug.
 */
const ANSWERS_PER_CARD_MAX = 10;

/**
 * Write `fixture` through the Flashcards app's real write paths: each deck
 * through `importDeck` (the import tool's path — every payload checked by
 * the deck's kind as this host declares it, deriving what its writer derives
 * here, one transaction, one history version, the first section with cards
 * picked) — a deck whose kind this host does not declare is refused, so the
 * seed fails, never a visitor's click; then each of its rounds played through the round endpoints
 * on `host`, as the round screen plays one — start, then the queue's head
 * answered until the queue is empty. Any refusal throws, naming the deck.
 */
export async function writeFlashcardsFixture(
  fixture: FlashcardsFixture,
  host: FixtureHost,
): Promise<void> {
  for (const deck of fixture.decks) {
    const deckId = await writeDeck(deck);
    for (const round of deck.rounds ?? [])
      await playRound(host, deck.name, deckId, round);
  }
}

async function writeDeck(deck: FlashcardsFixtureDeck): Promise<string> {
  const outcome = await importDeck({
    deck: deck.name,
    create: { kind: deck.kind.id },
    document: deck.document,
    removeCards: 0,
    by: "fixture",
  });
  if (outcome.kind === "refused")
    throw new Error(
      `[flashcards fixture] deck "${deck.name}" refused: ${outcome.problems.join("; ")}`,
    );
  return outcome.deckId;
}

async function playRound(
  host: FixtureHost,
  deckName: string,
  deckId: string,
  round: FlashcardsFixtureRound,
): Promise<void> {
  const send = (path: string, init: RequestInit) =>
    host.request(
      new Request(new URL(path, "http://flashcards-fixture.invalid"), init),
    );
  const started = await readEndpointResponse(
    startRoundEndpoint,
    await sendEndpointRequest(
      send,
      startRoundEndpoint,
      { deckId },
      { body: { mode: round.mode, size: round.size } },
    ),
  );
  if (started.kind !== "started")
    throw new Error(
      `[flashcards fixture] deck "${deckName}": a ${round.mode} round found nothing to ask`,
    );
  const roundId = started.roundId;
  for (let i = 0; ; i++) {
    const view = await loadRoundView(db, roundId);
    const gone = new Set(view.goneCardIds);
    const state = roundState(view.round, view.answers, (id) => !gone.has(id));
    const head = state.queue[0];
    if (state.done || head === undefined) return;
    if (i >= view.round.items.length * ANSWERS_PER_CARD_MAX)
      throw new Error(
        `[flashcards fixture] deck "${deckName}": the round never empties with answers ${round.answers.join(", ")}`,
      );
    const res = await readEndpointResponse(
      answerCardEndpoint,
      await sendEndpointRequest(
        send,
        answerCardEndpoint,
        { roundId },
        {
          body: {
            seq: state.nextSeq,
            cardId: head,
            answer: round.answers[i % round.answers.length]!,
            amends: null,
          },
        },
      ),
    );
    if (res.kind !== "recorded")
      throw new Error(
        `[flashcards fixture] deck "${deckName}": an answer was ${res.kind}`,
      );
    if (res.done) return;
  }
}
