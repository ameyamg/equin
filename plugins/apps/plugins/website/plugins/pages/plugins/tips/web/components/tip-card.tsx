import { useState, type ReactNode, type Ref } from "react";
import type { MediaRef } from "@plugins/fields/plugins/media/core";
import { FormattedTextView } from "@plugins/fields/plugins/formatted-text/web";
import { useAssetSrc } from "@plugins/infra/plugins/endpoints/web";
import { MediaPlayer } from "@plugins/media/plugins/player/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  ImageGallery,
  useImageViewerTrigger,
} from "@plugins/primitives/plugins/overlay/plugins/image-viewer/web";
import type { AssetPath } from "@plugins/infra/plugins/endpoints/core";
import type { SiteFeedValues } from "@plugins/apps/plugins/deploy/plugins/site-feeds/core";
import type { SiteFeedPreviewProps } from "@plugins/apps/plugins/deploy/plugins/site-feeds/plugins/box/web";
import { tipsFeed, type TipsFeed } from "../../core";
import "./tips.css";

type TipsFields = TipsFeed["fields"];

/** When a tip was published, as every surface of the page writes it: "Nov 23, 2026". */
export function TipDate({ publishedAt }: { publishedAt: Date | null }) {
  const fmt = useDateFormatter();
  if (publishedAt === null) return <>Not published yet</>;
  return (
    <time dateTime={publishedAt.toISOString()}>
      {fmt.date(publishedAt, { month: "short", year: "always" })}
    </time>
  );
}

/**
 * One tip whole, as the tips page draws it: when it was published, its title,
 * its text (formatted: bold, key caps, links, line breaks —
 * `fields/formatted-text`), its media in order, then `footer` (the page's
 * Copy link / Discuss on Discord). Its screenshots are one gallery: a click
 * opens the full-window viewer, ← / → step through that tip's other
 * screenshots.
 *
 * Presentation only, over plain values, so every surface showing a tip — the
 * list's item, the grid's dialog, the editor's review of a proposed change
 * (`TipPreview`) — draws the same thing. `publishedAt` null reads "Not
 * published yet", `mediaAsset` says where each file is read from (the box's
 * public media route on the site, the attachment route in the editor), `ref`
 * lands on the root, `onMediaOpen` runs when a screenshot is opened. The date
 * line is `.website-tip-date`: the list hides it where its gutter shows the
 * date instead.
 */
export function TipCard({
  values,
  publishedAt,
  mediaAsset,
  ref,
  onMediaOpen,
  title,
  footer,
}: {
  values: SiteFeedValues<TipsFields>;
  publishedAt: Date | null;
  mediaAsset: (media: MediaRef) => AssetPath;
  ref?: Ref<HTMLDivElement>;
  onMediaOpen?: () => void;
  /** The title's element, when a surface names it otherwise (a dialog's title). */
  title?: (text: string) => ReactNode;
  footer?: ReactNode;
}) {
  const { body, media } = values;
  return (
    <div ref={ref} className="website-tip">
      <p className="website-tip-date">
        <TipDate publishedAt={publishedAt} />
      </p>
      {values.title !== "" &&
        (title ? (
          title(values.title)
        ) : (
          <h2 className="website-tip-title">{values.title}</h2>
        ))}
      {body !== "" && (
        <p className="website-tip-body">
          <FormattedTextView source={body} />
        </p>
      )}
      <ImageGallery>
        {media.map((ref) => (
          <TipMedia
            key={ref.attachmentId}
            asset={mediaAsset(ref)}
            media={ref}
            onOpen={onMediaOpen}
          />
        ))}
      </ImageGallery>
      {footer}
    </div>
  );
}

/**
 * A tip's values as the site would draw them, for the editor's review of a
 * proposal (`SiteFeeds.Feed`'s `preview`, loaded lazily). Values that no
 * longer fit the feed are said, never drawn half.
 */
export function TipPreview({
  values,
  publishedAt,
  mediaAsset,
}: SiteFeedPreviewProps) {
  const parsed = tipsFeed.valuesSchema.safeParse(values);
  if (!parsed.success) {
    return (
      <Text tone="destructive">
        This tip does not fit the feed&apos;s fields: {parsed.error.message}
      </Text>
    );
  }
  return (
    <TipCard
      values={parsed.data}
      publishedAt={publishedAt}
      mediaAsset={mediaAsset}
    />
  );
}

/**
 * One screenshot or video of a tip, from where `asset` says. A video plays in
 * the themed player (byte ranges, so it seeks), looping while it is on screen
 * (`autoPlay="in-view"`) and without sound (`silent`: no volume controls),
 * like a GIF; nothing is kept across a reload, so a clip always plays again
 * when read.
 */
function TipMedia({
  asset,
  media,
  onOpen,
}: {
  asset: AssetPath;
  media: MediaRef;
  onOpen: (() => void) | undefined;
}) {
  const src = useAssetSrc(asset);
  const [failed, setFailed] = useState<string | null>(null);
  if (src.kind === "loading") {
    return (
      <Loading variant="block" className="website-tip-media aspect-video" />
    );
  }
  if (src.kind !== "ready") return <MediaProblem message={src.message} />;
  if (failed !== null) return <MediaProblem message={failed} />;
  if (media.mime.startsWith("video/")) {
    return (
      <MediaPlayer
        kind="video"
        src={src.src}
        label={media.filename}
        autoPlay="in-view"
        silent
        keep={null}
        onError={(error) =>
          setFailed(
            `The video could not be played${error?.message ? `: ${error.message}` : "."}`,
          )
        }
        className="website-tip-media aspect-video"
      />
    );
  }
  return <TipImage src={src.src} media={media} onOpen={onOpen} />;
}

/**
 * A screenshot at the tip's width; a click (or Enter) opens it in the
 * enclosing tip's image viewer, which grows out of this box.
 */
function TipImage({
  src,
  media,
  onOpen,
}: {
  src: string;
  media: MediaRef;
  onOpen: (() => void) | undefined;
}) {
  const trigger = useImageViewerTrigger<HTMLButtonElement>({
    src,
    name: media.filename,
    width: media.width,
    height: media.height,
  });
  return (
    <button
      type="button"
      aria-label={`Open ${media.filename}`}
      className="website-tip-media block cursor-zoom-in"
      {...trigger}
      onClick={(event) => {
        trigger.onClick(event);
        onOpen?.();
      }}
    >
      <img
        src={src}
        alt={media.filename}
        width={media.width}
        height={media.height}
        loading="lazy"
        decoding="async"
        className="block h-auto w-full"
      />
    </button>
  );
}

/** What stands in a file's place when it cannot be shown, saying why. */
function MediaProblem({ message }: { message: string }) {
  return (
    <Center className={cn("website-tip-media aspect-video")}>
      <Text tone="muted">{message}</Text>
    </Center>
  );
}
