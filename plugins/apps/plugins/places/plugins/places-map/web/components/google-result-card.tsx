import type { ReactNode } from "react";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Pin } from "@plugins/primitives/plugins/css/plugins/pin/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Part } from "@plugins/primitives/plugins/css/plugins/surface-parts/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Button, cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { useIsHovered } from "@plugins/primitives/plugins/data-view/web";
import type { LinkedHover } from "@plugins/primitives/plugins/data-view/core";
import type { PlaceCandidate } from "@plugins/integrations/plugins/google-maps/plugins/places-api/core";
import { clipClasses } from "@plugins/primitives/plugins/css/plugins/clip/web";
import type { GoogleResultVisual } from "../internal/google-result";
import type { AskPickNote } from "../internal/ask-picks";
import { OpenNowLine, RatingLine } from "./place-facts";
import { PlacePhotoWash } from "./place-glyph";
import { PickSources } from "./pick-sources";
import { ResultRow } from "../parts/result-row";

const saveIcon = symbol("add");
const savedIcon = symbol("check");
const offMapIcon = symbol("north-east");
const whyIcon = symbol("auto-awesome");

/** One Google hit as a card shows it, whatever rung of the search gave it. */
export interface GoogleHit {
  placeId: string;
  name: string;
  /** "Sichuan restaurant · 184 Rue Saint-Martin" — or the autocomplete second line. */
  line: string | undefined;
  /** The full hit (`rich` / `basic` rungs); absent for an autocomplete name. */
  result: PlaceCandidate | undefined;
  visual: GoogleResultVisual;
  /** Outside the map's view (the search is biased to it, not limited by it). */
  offMap: boolean;
}

/**
 * A Google result in the search panel: a strip of Google's first three photos
 * of it (the would-be tags' colour and icon where there is none), the name, Google's rating · count · price, its type and address, whether it
 * is open now — and Save, which adds it auto-tagged; a place already saved
 * says so and opens it instead. Hovering it lifts its ghost pin on the map,
 * and its pin hovered highlights it (read here from `hover`, so a hover
 * re-renders the card it changes, never the list). With `onOpen`, a click
 * anywhere else on it opens its detail card (a full-bleed hit button behind
 * the content).
 */
export function GoogleResultCard({
  hit,
  hover,
  saved,
  onSave,
  onOpenSaved,
  pick,
  onOpen,
}: {
  hit: GoogleHit;
  /** The linked Google-result hover, by place id: the card reports its
   *  enter / leave to it (a claim or a release) and reads whether it is lit. */
  hover: LinkedHover;
  saved: boolean;
  onSave: () => Promise<void>;
  onOpenSaved: () => void;
  /**
   * One of Sonnet's picks: Google's photo of it with its rank on the corner
   * (the number its pin carries), why it fits in place of the open-now line —
   * the reason names the hours it checked — then what makes it special and
   * where Sonnet read about it.
   */
  pick?: AskPickNote;
  /** Open the place's detail card. */
  onOpen?: () => void;
}): ReactNode {
  const { result } = hit;
  const highlighted = useIsHovered(hover, hit.placeId);
  return (
    <ResultRow
      placeId={hit.placeId}
      highlighted={highlighted}
      onHover={(over) => hover.report(hit.placeId, over)}
      open={
        onOpen === undefined ? undefined : { label: `Show ${hit.name}`, onOpen }
      }
    >
      <Stack
        gap="sm"
        // Over the hit button: clicks pass through but to its controls.
        className={cn(
          "relative",
          onOpen !== undefined &&
            "pointer-events-none [&_a]:pointer-events-auto [&_button]:pointer-events-auto",
        )}
      >
        <PhotoStrip hit={hit} pick={pick} />
        <Stack gap="2xs">
          <Line className="gap-sm">
            <Text variant="label" tone="strong">
              {hit.name}
            </Text>
            <Fill />
            {saved ? (
              <Button
                variant="ghost"
                shape="pill"
                className="text-success"
                onClick={onOpenSaved}
              >
                <Icon icon={savedIcon} />
                Saved
              </Button>
            ) : (
              <Button
                variant="outline"
                shape="pill"
                onClick={onSave}
                aria-label={`Save ${hit.name}`}
              >
                <Icon icon={saveIcon} />
                Save
              </Button>
            )}
          </Line>
          {result === undefined ? null : <RatingLine details={result} />}
          {hit.line === undefined ? null : (
            <Text variant="caption" tone="muted">
              {hit.line}
            </Text>
          )}
          {pick === undefined ? null : (
            <Part.Card wash="accent">
              <Stack direction="row" align="start" gap="xs">
                <Icon icon={whyIcon} className="size-3.5" />
                <Text variant="caption">{pick.why}</Text>
              </Stack>
            </Part.Card>
          )}
          {pick?.about === undefined ? null : (
            <Text variant="caption">{pick.about}</Text>
          )}
          {pick === undefined || pick.sources.length === 0 ? null : (
            <PickSources sources={pick.sources} />
          )}
          {pick !== undefined ||
          (result === undefined && !hit.offMap) ? null : (
            <Line className="gap-sm">
              {result === undefined ? null : <OpenNowLine details={result} />}
              <Fill />
              {hit.offMap ? (
                <Line className="gap-2xs text-muted-foreground">
                  <Icon icon={offMapIcon} className="size-3.5" />
                  <Text variant="caption" tone="muted">
                    off the map
                  </Text>
                </Line>
              ) : null}
            </Line>
          )}
        </Stack>
      </Stack>
    </ResultRow>
  );
}

/**
 * Google's first three photos of a hit, as a strip across the card: its own
 * pick large on the left, the next two beside it. Each cell is the would-be
 * tags' wash and icon until its photo loads, and stays so when Google has no
 * such photo (or this month's photo quota is used). A pick carries its rank
 * (the number its pin carries) on the corner.
 */
function PhotoStrip({
  hit,
  pick,
}: {
  hit: GoogleHit;
  pick: AskPickNote | undefined;
}): ReactNode {
  const { visual } = hit;
  const wash = {
    colors: [visual.mainColor],
    mainColor: visual.mainColor,
    icon: visual.icon,
  };
  const cell = (n: number) => (
    <PlacePhotoWash
      visual={wash}
      googlePlaceId={hit.placeId}
      photo={n}
      iconClassName={cn(n === 0 ? "size-8" : "size-5")}
    />
  );
  return (
    <div aria-hidden className="relative">
      {/* Halves: its own pick, then the next two sharing the other half. */}
      <Stack
        direction="row"
        gap="2xs"
        className={cn(
          "h-22 rounded-md",
          clipClasses({ axis: "both", fill: false }),
        )}
      >
        <Fill>{cell(0)}</Fill>
        <Fill>
          <Stack direction="row" gap="2xs" className="h-full">
            <Fill>{cell(1)}</Fill>
            <Fill>{cell(2)}</Fill>
          </Stack>
        </Fill>
      </Stack>
      {pick === undefined ? null : (
        <Pin to="top-left" offset="xs" decorative>
          <Center className="size-5 rounded-full bg-primary text-primary-foreground">
            <Text variant="count">{pick.n}</Text>
          </Center>
        </Pin>
      )}
    </div>
  );
}
