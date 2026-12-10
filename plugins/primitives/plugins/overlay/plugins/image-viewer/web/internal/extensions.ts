import type { ReactNode } from "react";
import type { IconRef } from "@plugins/ui/plugins/icons/core";
import type { ViewerImage } from "./types";

/** The image on screen, handed to an extension: what an action runs on and
 *  what a details body describes. */
export interface ViewerImageContext {
  readonly image: ViewerImage;
  /** Its place in the `images` the viewer was given. */
  readonly index: number;
  /** Close the viewer (it shrinks back into its thumbnail, as on Esc). */
  close(): void;
}

/**
 * One action a caller adds to the viewer's top bar for the image on screen
 * (the Image Studio's Iterate, Remix). Data, not a component: the viewer draws
 * it in its own chrome as an icon button (its label the tooltip) — lists its key in the `?` sheet, and runs it.
 */
export type ViewerImageAction = ViewerImageActionBase &
  (
    | {
        /** A promise keeps the button pending until it settles. */
        run(ctx: ViewerImageContext): void | Promise<void>;
        readonly unavailable?: never;
      }
    | {
        /**
         * Why the action cannot run now (the Image Studio's Remix on a host
         * that cannot generate): drawn disabled with this as its tooltip, its
         * shortcut doing nothing. Such an action has no `run`.
         */
        readonly unavailable: string;
        readonly run?: never;
      }
  );

interface ViewerImageActionBase {
  /** Stable among this image's actions (React key, shortcut ownership). */
  readonly id: string;
  readonly label: string;
  readonly icon: IconRef;
  /** `"primary"`: drawn in the accent fill — the one thing to do next. At most one. */
  readonly emphasis?: "primary";
  /** One printable key, pressed without ⌘ / Ctrl / Alt. A key the viewer
   *  already answers (or another action's) is refused at render. */
  readonly shortcut?: string;
}

/**
 * What a caller adds to one viewer instance. Props, not a global slot: the
 * actions and details depend on the caller's own records. Omitted: the plain
 * viewer, unchanged.
 */
export interface ViewerExtensions {
  /** The top-bar actions for the image on screen, after the counter and
   *  before the viewer's own (open, copy, download). */
  actions?: (ctx: ViewerImageContext) => readonly ViewerImageAction[];
  /**
   * A details panel beside the image. The viewer owns the panel — its toggle
   * (an Info button and `I`), its place (docked right, the image refitting
   * into the room left of it; over the image on a narrow window), and its open
   * state, remembered on this device — and the caller owns its body. Hidden in
   * the slideshow.
   */
  details?: {
    /** The toggle's name, e.g. "Info". */
    label: string;
    /** The panel's body for the image on screen. Compose it from
     *  `ViewerDetailsSection` / `ViewerDetailsRow`. */
    render: (ctx: ViewerImageContext) => ReactNode;
  };
}
