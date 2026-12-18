import { useMemo, type ReactNode } from "react";
import {
  Pane,
  PaneChrome,
  defineRoute,
  useOpenPane,
} from "@plugins/primitives/plugins/pane/web";
import { useLive } from "@plugins/network/plugins/live/web";
import {
  matchResource,
  useCombinedResources,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  Button,
  ControlSizeProvider,
  WithTooltip,
  cn,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Grid } from "@plugins/primitives/plugins/css/plugins/grid/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Card } from "@plugins/primitives/plugins/css/plugins/card/web";
import { Meter } from "@plugins/primitives/plugins/css/plugins/meter/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { activationProps } from "@plugins/primitives/plugins/link-gesture/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import { jukeboxApp } from "@plugins/apps/plugins/jukebox/plugins/shell/core";
import {
  EXPLORE_FIRST_YEAR,
  jukeboxExplore,
  type Explore,
  type JukeboxTag,
  type SavedViewId,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/core";
import {
  useJukeboxTags,
  useSweepVideos,
} from "@plugins/apps/plugins/jukebox/plugins/library-core/web";
import {
  savedViewPane,
  useLibraryLinks,
  usePlayScope,
} from "@plugins/apps/plugins/jukebox/plugins/library/web";
import { ONE_SERIES } from "@plugins/primitives/plugins/metrics/plugins/chart-kit/core";

const checkIcon = symbol("travel-explore");

/** The library seen whole: when each genre was saved, who most, what to tidy. */
export const explorePane = Pane.define({
  title: "Explore",
  route: defineRoute({ id: "jukebox-explore", segment: "explore" }),
  app: jukeboxApp,
  component: ExplorePane,
});

function ExplorePane(): ReactNode {
  const explore = useLive(jukeboxExplore);
  const tags = useJukeboxTags();
  const reads = useCombinedResources({ explore, tags });
  return (
    <PaneChrome pane={explorePane} layout="page">
      {matchResource(reads, {
        loading: () => <Loading variant="rows" count={8} />,
        ready: ({ explore: e, tags: t }) => (
          <Stack gap="xl">
            <Text as="h1" variant="headline">
              Your taste, mapped
            </Text>
            <Headline explore={e} />
            <Heatmap explore={e} tags={t} />
            <Grid minCellWidth="22rem" mode="fit" gap="lg">
              <TopArtists explore={e} />
              <Housekeeping explore={e} />
            </Grid>
          </Stack>
        ),
      })}
    </PaneChrome>
  );
}

/** A year column's name: the first one holds every earlier save ("≤'13"). */
function yearLabel(year: number, short: boolean): string {
  const y = short ? `'${String(year).slice(2)}` : String(year);
  return year === EXPLORE_FIRST_YEAR ? `≤${y}` : y;
}

function StatTile({
  value,
  label,
}: {
  value: ReactNode;
  label: ReactNode;
}): ReactNode {
  return (
    <Card>
      <Stack gap="xs">
        <Text variant="title" className="tabular-nums">
          {value}
        </Text>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      </Stack>
    </Card>
  );
}

function Headline({ explore }: { explore: Explore }): ReactNode {
  const busiest = explore.years.reduce<Explore["years"][number] | null>(
    (best, y) => (best === null || y.count > best.count ? y : best),
    null,
  );
  const playable =
    explore.songs === 0
      ? 0
      : Math.round((100 * explore.playable) / explore.songs);
  return (
    <Grid minCellWidth="10rem" mode="fit" gap="md">
      <StatTile value={explore.songs.toLocaleString()} label="songs" />
      <StatTile value={explore.artists.toLocaleString()} label="artists" />
      <StatTile
        value={busiest === null ? "—" : yearLabel(busiest.year, false)}
        label={
          busiest === null
            ? "busiest year"
            : `busiest year · ${busiest.count.toLocaleString()} saves`
        }
      />
      <StatTile value={`${playable}%`} label="playable here (YouTube)" />
    </Grid>
  );
}

/**
 * A count's shade: the one-series chart colour (`--chart-1`, as every
 * single-series chart) mixed into the empty cell's surface,
 * darker for more. Square-root scaled, so a genre's
 * quiet years still read against its one busy one; an empty cell is the bare
 * surface.
 */
function shade(count: number, max: number): string {
  if (count === 0 || max === 0) return "var(--muted)";
  const pct = Math.round(18 + 82 * Math.sqrt(count / max));
  return `color-mix(in oklab, ${ONE_SERIES} ${pct}%, var(--muted))`;
}

function Heatmap({
  explore,
  tags,
}: {
  explore: Explore;
  tags: readonly JukeboxTag[];
}): ReactNode {
  const { tagLink } = useLibraryLinks();
  const play = usePlayScope();
  const here = useOpenPane().to(explorePane, {}, { mode: "root" });
  const names = useMemo(
    () => new Map(tags.map((t) => [t.id as string, t.name])),
    [tags],
  );
  const lastYear = Math.max(
    new Date().getUTCFullYear(),
    ...explore.years.map((y) => y.year),
  );
  const years: number[] = [];
  for (let y = EXPLORE_FIRST_YEAR; y <= lastYear; y++) years.push(y);
  const max = Math.max(
    0,
    ...explore.genres.flatMap((g) => g.years.map((y) => y.count)),
  );
  return (
    <Stack gap="sm">
      <Stack direction="row" gap="sm" align="baseline">
        <Text as="h2" variant="heading">
          When each genre caught you
        </Text>
        <Text variant="caption" tone="muted">
          songs saved per year
        </Text>
      </Stack>
      {explore.genres.length === 0 ? (
        <Text variant="body" tone="muted">
          No song is filed under a genre yet.
        </Text>
      ) : (
        <Card>
          <Scroll axis="x">
            {/* xs: a cell is a compact control's height. */}
            <ControlSizeProvider size="xs">
              <Stack gap="2xs" className="min-w-160">
                <Stack direction="row" gap="2xs" align="center">
                  <span className={cn("w-36", rigidClass())} />
                  {years.map((year) => (
                    <Fill key={year}>
                      <WithTooltip
                        content={
                          year === EXPLORE_FIRST_YEAR
                            ? `Saved in ${year} or before: the bookmarks were imported on 18 Mar ${year}`
                            : undefined
                        }
                      >
                        <Text
                          as="div"
                          variant="caption"
                          tone="muted"
                          className="text-center tabular-nums"
                        >
                          {yearLabel(year, true)}
                        </Text>
                      </WithTooltip>
                    </Fill>
                  ))}
                </Stack>
                {explore.genres.map((genre) => {
                  const name = names.get(genre.tagId) ?? "Untitled genre";
                  const cells = new Map(genre.years.map((y) => [y.year, y]));
                  return (
                    <Stack
                      key={genre.tagId}
                      direction="row"
                      gap="2xs"
                      align="center"
                    >
                      <span className={cn("w-36", rigidClass())}>
                        <Button
                          variant="link"
                          className="h-auto max-w-full"
                          {...activationProps(tagLink(genre.tagId))}
                        >
                          <Line>
                            <Text variant="label" tone="subtle">
                              {name}
                            </Text>
                          </Line>
                        </Button>
                      </span>
                      {years.map((year) => {
                        const cell = cells.get(year);
                        const count = cell?.count ?? 0;
                        const playable = cell?.playable ?? 0;
                        const when = yearLabel(year, false);
                        const saved = `${name} · ${when} — ${count.toLocaleString()} song${count === 1 ? "" : "s"}`;
                        // A cell whose songs are all off YouTube or dead
                        // plays nothing: say so, and offer no press.
                        const text =
                          count === 0 || playable === count
                            ? saved
                            : `${saved}, ${playable.toLocaleString()} play${playable === 1 ? "s" : ""} here`;
                        return (
                          <Fill key={year}>
                            <WithTooltip content={text}>
                              <Button
                                variant="ghost"
                                aria-label={
                                  playable === 0
                                    ? text
                                    : `${text}: shuffle them`
                                }
                                disabled={playable === 0}
                                className="w-full rounded-sm hover:state-ring-thin hover:outline-foreground disabled:opacity-100"
                                style={{ background: shade(count, max) }}
                                onClick={() =>
                                  play({
                                    query: {
                                      scope: {
                                        kind: "tag",
                                        tagId: genre.tagId,
                                      },
                                      group: {
                                        by: "addedAt",
                                        from: new Date(
                                          year === EXPLORE_FIRST_YEAR
                                            ? 0
                                            : Date.UTC(year, 0, 1),
                                        ).toISOString(),
                                        to: new Date(
                                          Date.UTC(year + 1, 0, 1),
                                        ).toISOString(),
                                      },
                                    },
                                    name: `${name} in ${when}`,
                                    link: here,
                                    mode: "shuffled",
                                  })
                                }
                              />
                            </WithTooltip>
                          </Fill>
                        );
                      })}
                    </Stack>
                  );
                })}
                <Legend max={max} />
              </Stack>
            </ControlSizeProvider>
          </Scroll>
        </Card>
      )}
    </Stack>
  );
}

function Legend({ max }: { max: number }): ReactNode {
  const steps = [1, max / 8, max / 3, max].map((v) => Math.max(1, v));
  return (
    <Stack direction="row" gap="xs" align="center">
      <Text variant="caption" tone="muted">
        fewer
      </Text>
      {steps.map((v, i) => (
        <span
          key={i}
          aria-hidden
          className={cn("h-2.5 w-3.5 rounded-xs", rigidClass())}
          style={{ background: shade(v, max) }}
        />
      ))}
      <Text variant="caption" tone="muted">
        more
      </Text>
    </Stack>
  );
}

function TopArtists({ explore }: { explore: Explore }): ReactNode {
  const { artistLink } = useLibraryLinks();
  const most = explore.topArtists[0]?.songs ?? 0;
  return (
    <Card>
      <Stack gap="md">
        <Text as="h2" variant="heading">
          Most-saved artists
        </Text>
        {explore.topArtists.length === 0 ? (
          <Text variant="body" tone="muted">
            No artist yet.
          </Text>
        ) : (
          <Stack gap="2xs">
            {explore.topArtists.map((a) => (
              <Button
                key={a.id}
                variant="ghost"
                className="h-auto w-full"
                aria-label={`${a.name}, ${a.songs} songs`}
                {...activationProps(artistLink(a.id))}
              >
                <Stack
                  direction="row"
                  gap="sm"
                  align="center"
                  className="w-full"
                >
                  <Line className={cn("w-36", rigidClass())}>
                    <Text variant="label" tone="subtle">
                      {a.name}
                    </Text>
                  </Line>
                  <Fill>
                    <Meter value={a.songs / most} label={a.name} />
                  </Fill>
                  <Text
                    variant="count"
                    tone="muted"
                    className={cn("w-8 text-right", rigidClass())}
                  >
                    {a.songs}
                  </Text>
                </Stack>
              </Button>
            ))}
          </Stack>
        )}
      </Stack>
    </Card>
  );
}

function Housekeeping({ explore }: { explore: Explore }): ReactNode {
  const h = explore.housekeeping;
  const sweep = useSweepVideos();
  return (
    <Card>
      <Stack gap="md">
        <Text as="h2" variant="heading">
          Housekeeping
        </Text>
        <Grid minCellWidth="8rem" mode="fit" gap="sm">
          <ChoreTile viewId="twice" count={h.savedTwice} label="saved twice" />
          <ChoreTile
            viewId="elsewhere"
            count={h.notOnYouTube}
            label="not on YouTube"
          />
          <ChoreTile
            viewId="dead"
            count={h.deleted}
            label="deleted from YouTube"
          />
        </Grid>
        {h.unchecked === 0 ? (
          <Text variant="caption" tone="muted">
            Every video was checked with YouTube.
          </Text>
        ) : (
          <Cluster gap="sm" align="center">
            <Text variant="caption" tone="muted">
              {h.unchecked.toLocaleString()} video
              {h.unchecked === 1 ? " was" : "s were"} never checked with
              YouTube: more may be deleted.
            </Text>
            <Button variant="outline" onClick={() => sweep.mutateAsync({})}>
              <Icon icon={checkIcon} />
              Check them
            </Button>
          </Cluster>
        )}
      </Stack>
    </Card>
  );
}

/** One chore: its count, opening the list of songs it counts. */
function ChoreTile({
  viewId,
  count,
  label,
}: {
  viewId: SavedViewId;
  count: number;
  label: string;
}): ReactNode {
  const openPane = useOpenPane();
  return (
    <Button
      variant="outline"
      className="h-auto w-full"
      disabled={count === 0}
      {...activationProps(
        openPane.to(savedViewPane, { viewId }, { mode: "root" }),
      )}
    >
      <Stack gap="2xs" className="w-full">
        <Text variant="title" className="tabular-nums">
          {count.toLocaleString()}
        </Text>
        <Text variant="caption" tone="muted">
          {label}
        </Text>
      </Stack>
    </Button>
  );
}
