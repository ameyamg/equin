import type { ReactElement, ReactNode } from "react";
import {
  directionProblem,
  updateDeckSettingsEndpoint,
  ROUND_SIZE_MAX,
  type DeckId,
  type NodeId,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import { useCardKindParts } from "@plugins/apps/plugins/flashcards/plugins/decks/web";
import {
  deckOrder,
  startRoundEndpoint,
  type DeckProgress,
} from "@plugins/apps/plugins/flashcards/plugins/memory/core";
import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import {
  useCombinedResources,
  ResourceErrorInline,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import { Meter } from "@plugins/primitives/plugins/css/plugins/meter/web";
import { NumberStepper } from "@plugins/primitives/plugins/css/plugins/number-stepper/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { closeChecked } from "@plugins/primitives/plugins/tree/core";
import { useToast } from "@plugins/shell/plugins/notifications/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  useDeckDetail,
  type DeckRow,
  type NodeRow,
} from "../internal/deck-reads";
import { FacePicker } from "./face-picker";
import { SectionPicker } from "./section-picker";
import "./deck-card.css";

const chevronIcon = symbol("chevron-right");
const playIcon = symbol("play-arrow");

/** The deck's round-size step (the prototype's − / +). */
const SIZE_STEP = 5;

/**
 * One deck (the prototype's `.deck`): its name, what is picked, how much of
 * the deck is known, and Play — which starts a round at once. Pressing the
 * name opens the card onto what to study: the sections (any of them, in any
 * order), the faces shown and recalled, how many cards, Play. Every choice is
 * saved on the deck as it is made.
 */
export function DeckCard({
  deck,
  open,
  onToggle,
}: {
  deck: DeckRow;
  open: boolean;
  onToggle: () => void;
}): ReactElement {
  const detail = useDeckDetail(deck.id);
  const all = useCombinedResources({
    nodes: detail.nodes,
    placements: detail.placements,
    progress: detail.progress,
    generations: detail.generations,
  });
  const settings = useEndpointMutation(updateDeckSettingsEndpoint);
  const save = (body: Parameters<typeof settings.mutateAsync>[0]["body"]) =>
    settings.mutateAsync({ params: { deckId: deck.id }, body });

  if (all.status === "loading" || all.status === "error")
    return (
      <div className="fc-deck">
        <div className="fc-deck-top">
          <DeckInfo
            deck={deck}
            open={open}
            onToggle={onToggle}
            summary={null}
          />
        </div>
        {all.status === "loading" ? (
          <Loading variant="text" />
        ) : (
          <ResourceErrorInline
            variant="block"
            subject="this deck"
            error={all.error}
            refetch={all.refetch}
          />
        )}
      </div>
    );

  const { nodes, placements, progress, generations } = all.data;
  const picked = closeChecked(nodes, deck.pickedNodeIds);
  const cardCount = deckOrder(nodes, placements, picked as Set<NodeId>).length;
  const play = (
    <PlayButton
      deckId={deck.id}
      mode={deck.lastMode}
      size={deck.roundSize}
      disabled={cardCount === 0}
    >
      {open ? (
        <>
          Play <span>{deck.roundSize}</span>
        </>
      ) : (
        <>
          <span>{deck.roundSize}</span> cards
        </>
      )}
    </PlayButton>
  );
  return (
    <div className="fc-deck" data-open={open ? "" : undefined}>
      <div className="fc-deck-top">
        <DeckInfo
          deck={deck}
          open={open}
          onToggle={onToggle}
          summary={pickedSummary(nodes, picked)}
        />
        {open ? null : play}
      </div>
      <KnownStrip progress={progress} />
      {open ? (
        <div className="fc-deck-body">
          <SectionPicker
            kind={deck.kind}
            nodes={nodes}
            picked={picked}
            progress={progress}
            generations={generations}
            onPick={(next) => save({ pickedNodeIds: [...next] as NodeId[] })}
          />
          <DeckFaces deck={deck} onSave={save} />
          <div className="fc-deck-foot">
            <span className="fc-deck-count">{cardCount} cards selected</span>
            <NumberStepper
              className="fc-deck-size"
              value={deck.roundSize}
              min={1}
              max={ROUND_SIZE_MAX}
              step={SIZE_STEP}
              label="Cards per round"
              onChange={(roundSize) => void save({ roundSize })}
            />
            {play}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function DeckInfo({
  deck,
  open,
  onToggle,
  summary,
}: {
  deck: DeckRow;
  open: boolean;
  onToggle: () => void;
  summary: string | null;
}): ReactElement {
  return (
    <button
      type="button"
      className="fc-deck-info"
      aria-expanded={open}
      onClick={onToggle}
    >
      <span className="fc-deck-name">
        {deck.name}
        <Icon icon={chevronIcon} className="fc-deck-chevron" />
      </span>
      <span className="fc-deck-sum">{summary ?? " "}</span>
    </button>
  );
}

/** How much of the deck is known in its current direction (the prototype's `.deck-bar`). */
function KnownStrip({ progress }: { progress: DeckProgress }): ReactElement {
  const { known, total } = progress.deck;
  const share = total === 0 ? 0 : known / total;
  return (
    <Meter
      size="strip"
      value={share}
      label="Known"
      title={`${Math.round(share * 100)}% known`}
    />
  );
}

/**
 * The picked sections in words: the leaves picked, in deck order, joined
 * by " · " — or "Nothing selected".
 */
function pickedSummary(
  nodes: readonly NodeRow[],
  picked: ReadonlySet<string>,
): string {
  const parents = new Set(nodes.map((n) => n.parentId));
  const children = new Map<string | null, NodeRow[]>();
  for (const n of nodes) {
    const list = children.get(n.parentId) ?? [];
    list.push(n);
    children.set(n.parentId, list);
  }
  const names: string[] = [];
  const walk = (parent: string | null): void => {
    for (const n of (children.get(parent) ?? []).sort((a, b) =>
      a.rank < b.rank ? -1 : a.rank > b.rank ? 1 : 0,
    )) {
      if (!parents.has(n.id) && picked.has(n.id)) names.push(n.title);
      walk(n.id);
    }
  };
  walk(null);
  return names.length === 0 ? "Nothing selected" : names.join(" · ");
}

/** The Show / Recall pickers, for a kind that draws its faces as chips. */
function DeckFaces({
  deck,
  onSave,
}: {
  deck: DeckRow;
  onSave: (body: {
    showFaces: string[];
    recallFaces: string[];
  }) => Promise<unknown>;
}): ReactNode {
  const parts = useCardKindParts(deck.kind);
  if (parts?.FaceChip === undefined) return null;
  return (
    <FacePicker
      faces={parts.kind.faces}
      Chip={parts.FaceChip}
      show={deck.showFaces}
      recall={deck.recallFaces}
      onChange={(next) => {
        if (directionProblem(next) !== null)
          throw new Error(
            `face picker made no direction: ${directionProblem(next)}`,
          );
        void onSave({
          showFaces: [...next.show],
          recallFaces: [...next.recall],
        });
      }}
    />
  );
}

/** Play: a round of the deck's last mode and size, started at once. */
function PlayButton({
  deckId,
  mode,
  size,
  disabled,
  children,
}: {
  deckId: DeckId;
  mode: DeckRow["lastMode"];
  size: number;
  disabled: boolean;
  children: ReactNode;
}): ReactElement {
  const start = useEndpointMutation(startRoundEndpoint);
  const toast = useToast();
  return (
    <Button
      className="fc-play"
      disabled={disabled}
      onClick={async () => {
        const res = await start.mutateAsync({
          params: { deckId },
          body: { mode, size },
        });
        // The round screen (task-1796950989-1pb9x3) opens the started round.
        if (res.kind === "nothing-to-ask")
          toast({
            type: "flashcards-nothing-to-ask",
            category: "other",
            title: "Nothing to ask in what is picked",
            description: "Pick a section with cards, or another mode.",
          });
      }}
    >
      <Icon icon={playIcon} className="fc-play-icon" />
      {children}
    </Button>
  );
}
