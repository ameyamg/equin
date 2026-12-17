import type { ReactElement, ReactNode } from "react";
import { Ring } from "@plugins/primitives/plugins/css/plugins/ring/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import {
  Inset,
  Stack,
} from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { PluginErrorBoundary } from "@plugins/primitives/plugins/error-boundary/web";
import { Scroll } from "@plugins/primitives/plugins/css/plugins/scroll/web";
import { PortalHost } from "@plugins/primitives/plugins/overlay/plugins/portal-host/web";
import {
  prototypePickDocument,
  type PrototypeMeta,
} from "@plugins/apps/plugins/prototypes/plugins/files/core";
import {
  CANVAS_FRAME_ATTR,
  CANVAS_FRAME_KIND_ATTR,
  CANVAS_FRAME_STATUS_ATTR,
  PROTOTYPE_FRAME_KIND,
  type CanvasFrameStatus,
} from "@plugins/apps/plugins/prototypes/plugins/canvas/core";
import type {
  CanvasFrame,
  PrototypeFrame as PrototypeFrameModel,
  SourceFrame,
} from "../internal/canvas-model";
import type { FrameLayout } from "../internal/layout";
import type { PageExtent } from "../internal/page-extent";
import { FrameSource, type FrameResolution } from "../slots";
import { Pin } from "@plugins/primitives/plugins/css/plugins/pin/web";
import { Surface } from "@plugins/primitives/plugins/css/plugins/surface/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import { Icon } from "@plugins/ui/plugins/icons/web";
import {
  documentOptions,
  documentScenes,
  frameSceneOf,
  useFrameColorVars,
  useFramePicks,
  useFrameSrc,
  usePrototypeDetail,
} from "../context";
import { cn } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import type { CanvasSize } from "../internal/canvas-model";
import { GEOMETRY_MOTION, PAGE_MOTION } from "../internal/geometry-motion";
import { PrototypeFrame } from "./prototype-frame";

/** Everything the frame view is sized by, and the letter it publishes. */
export interface CanvasFrameViewProps {
  frame: CanvasFrame;
  meta: PrototypeMeta;
  /** The canvas-wide logical size and scale (`layoutFrames`). */
  layout: FrameLayout;
  /** The frame's letter, published for drivers (`data-canvas-frame`). */
  letter: string;
  wholePage?: boolean;
  /** This document's measured full height, when Whole page is on. */
  pageHeight?: number | null;
  /** This frame's extent, when Whole page is on (see `PageExtent`). */
  onPageExtent?: (extent: PageExtent) => void;
  /**
   * Draw the screen with no frame of its own — square, unringed, no drop — for
   * a surface where it IS the whole view (a full-screen presentation).
   * Default false: the canvas's framed screen.
   */
  bare?: boolean;
  /**
   * Wrap the screen in chrome that needs what a source frame resolved to (its
   * tag): the canvas's frame header, Present's hover tag. Defaults to the
   * screen alone. The resolution is `null` for a prototype frame.
   */
  children?: (
    screen: ReactNode,
    resolution: FrameResolution | null,
  ) => ReactNode;
}

/**
 * One frame of the canvas: its screen — a box at the canvas's size and scale —
 * showing either the prototype (its version, under its picks) or what a frame
 * source resolved to. Exported so Present renders the very same frame.
 */
export function CanvasFrameView(props: CanvasFrameViewProps): ReactElement {
  return props.frame.kind === "prototype" ? (
    <PrototypeFrameView {...props} frame={props.frame} />
  ) : (
    <SourceFrameView {...props} frame={props.frame} />
  );
}

function PrototypeFrameView({
  frame,
  meta,
  layout,
  letter,
  wholePage = false,
  pageHeight = null,
  onPageExtent = ignoreExtent,
  bare = false,
  children = justScreen,
}: CanvasFrameViewProps & { frame: PrototypeFrameModel }): ReactElement {
  const src = useFrameSrc(frame, meta);
  const { restarts } = usePrototypeDetail();
  const colorVars = useFrameColorVars(frame, meta);
  const scene = frameSceneOf(frame, meta);
  const picks = useFramePicks(frame, meta);
  const scenes = documentScenes(meta, frame.version);
  const options = documentOptions(meta, frame.version);
  const screen = (
    <Screen
      layout={layout}
      letter={letter}
      kind={PROTOTYPE_FRAME_KIND}
      status={src.kind === "ready" ? "found" : "unresolved"}
      bare={bare}
    >
      {src.kind === "ready" ? (
        <PrototypeFrame
          src={src}
          restart={restarts.get(frame.id) ?? 0}
          title={meta.title}
          width={layout.width}
          height={layout.height}
          scale={layout.scale}
          wholePage={wholePage}
          pageHeight={pageHeight}
          colorVars={colorVars}
          onPageExtent={onPageExtent}
          // An element picked inside names this prototype under every value
          // it shows, at the scene its live hash is on (it may have navigated
          // itself since it opened on the frame's scene).
          pickDocument={(location) =>
            prototypePickDocument({
              id: meta.name,
              options,
              picks,
              scenes,
              location,
            })
          }
        />
      ) : (
        // Prose, like an unresolved source: it reflows instead of zooming.
        <Inset pad="lg">
          <Text variant="body" tone="muted">
            {src.message}
          </Text>
        </Inset>
      )}
      {scene.kind === "undeclared" ? (
        <UndeclaredSceneNotice name={scene.name} />
      ) : null}
    </Screen>
  );
  return <>{children(screen, null)}</>;
}

const warningIcon = symbol("warning");

/**
 * Over a frame whose scene its document does not declare (a stale link, a
 * version from before the scene existed): the frame shows its start, and says
 * so — the client-side twin of the server's refusal of an undeclared pick (the
 * server never sees a fragment). App DOM over the screen, never in the page.
 */
function UndeclaredSceneNotice({ name }: { name: string }): ReactElement {
  return (
    <Pin to="bottom" offset="md">
      <Surface level="float">
        <Inset pad="sm">
          <Badge variant="attention" icon={<Icon icon={warningIcon} />}>
            No scene “{name}” in this version
          </Badge>
        </Inset>
      </Surface>
    </Pin>
  );
}

function SourceFrameView({
  frame,
  meta,
  layout,
  letter,
  bare = false,
  children = justScreen,
}: CanvasFrameViewProps & { frame: SourceFrame }): ReactElement {
  const { restarts } = usePrototypeDetail();
  return (
    <FrameSource.Dispatch source={frame.source} meta={meta}>
      {(resolution) =>
        children(
          <Screen
            layout={layout}
            letter={letter}
            kind={frame.source}
            status={resolution.status}
            bare={bare}
          >
            <SourceBody
              // A restart is a new rendering: remounted, a framed app
              // reloads at the page it was declared at.
              key={restarts.get(frame.id) ?? 0}
              resolution={resolution}
              layout={layout}
            />
          </Screen>,
          resolution,
        )
      }
    </FrameSource.Dispatch>
  );
}

/** A frame source's answer, painted inside the screen. */
function SourceBody({
  resolution,
  layout,
}: {
  resolution: FrameResolution;
  layout: FrameLayout;
}): ReactElement {
  switch (resolution.status) {
    case "loading":
      return (
        <Inset pad="lg">
          <Loading label={resolution.label ?? "Loading…"} />
        </Inset>
      );
    case "unresolved":
      // Prose, not a rendering: it reflows inside the screen instead of zooming.
      return (
        <Inset pad="lg">
          <Stack gap="sm">
            <Text variant="body">{resolution.title}</Text>
            {typeof resolution.detail === "string" ? (
              <Text variant="body" tone="muted">
                {resolution.detail}
              </Text>
            ) : (
              resolution.detail
            )}
          </Stack>
        </Inset>
      );
    case "found":
      return (
        // One crashing source costs its own frame, not the canvas.
        <PluginErrorBoundary
          slot="prototype-canvas-frame"
          label={resolution.tag}
        >
          <div
            // Laid out at the logical size, then scaled like a prototype frame
            // (following a layout change with it).
            className={cn("relative", PAGE_MOTION)}
            style={{
              width: layout.width,
              height: layout.height,
              transform: `scale(${String(layout.scale)})`,
              transformOrigin: "top left",
            }}
          >
            {/* A source renders in this document, so its popups would portal
                to <body> — over the whole canvas, unscaled, escaping the
                screen's clip and the swipe divider. Drawn inside the frame
                instead, they belong to it as an iframe's would. */}
            <PortalHost>
              {/* A source taller than the screen scrolls inside it, as an
                  iframe's document would (an exhibit's long field list); a
                  source sized to the screen (an app) never overflows. The
                  portal layer stays outside, so popups do not scroll away. */}
              <Scroll className="h-full">
                {resolution.render(layout.width, layout.height)}
              </Scroll>
            </PortalHost>
          </div>
        </PluginErrorBoundary>
      );
  }
}

/**
 * A framed screen's corners: a device's own (a phone's deep curve, a
 * tablet's), else the canvas frame's `rounded-xl`.
 */
function frameCorners(size: CanvasSize): string {
  if (
    size.kind === "preset" &&
    (size.preset === "Phone" || size.preset === "Phone landscape")
  )
    return "rounded-4xl";
  if (size.kind === "preset" && size.preset === "Tablet") return "rounded-3xl";
  return "rounded-xl";
}

/**
 * The screen box: the canvas's size at its scale, clipping what it shows —
 * framed (the size's corners, a hairline ring and the frame's deep drop) or
 * `bare`. Its size and corners glide with the layout (`GEOMETRY_MOTION`), in
 * step with the frame box around it. The box a driver photographs
 * (`data-canvas-frame*`).
 */
function Screen({
  layout,
  letter,
  kind,
  status,
  bare,
  children,
}: {
  layout: FrameLayout;
  letter: string;
  kind: string;
  status: CanvasFrameStatus;
  bare: boolean;
  children: ReactNode;
}): ReactElement {
  const { canvas } = usePrototypeDetail();
  return (
    <div
      className={cn(
        "relative bg-background",
        GEOMETRY_MOTION,
        !bare && [frameCorners(canvas.size), "shadow-2xl"],
      )}
      style={{
        width: layout.width * layout.scale,
        height: layout.visibleHeight * layout.scale,
        overflow: "hidden",
      }}
      {...{
        [CANVAS_FRAME_ATTR]: letter,
        [CANVAS_FRAME_KIND_ATTR]: kind,
        [CANVAS_FRAME_STATUS_ATTR]: status,
      }}
    >
      {children}
      {/* The frame's edge, over its page (which would cover a ring drawn on
          the frame itself). */}
      {bare ? null : <Ring weight="thin" className="ring-border" />}
    </div>
  );
}

function justScreen(screen: ReactNode): ReactNode {
  return screen;
}

function ignoreExtent(): void {}
