import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
  type Ref,
} from "react";
import {
  contentUrlOver,
  useAssetSrc,
  type AssetSrc,
  type ContentUrl,
  type ReadyContentUrl,
} from "@plugins/infra/plugins/endpoints/web";
import type {
  AssetPath,
  ContentPath,
} from "@plugins/infra/plugins/endpoints/core";
import { useTransport } from "@plugins/primitives/plugins/networking/web";
import { usePagePort } from "@plugins/infra/plugins/launcher/plugins/gateway-port/web";
import {
  namespaceUrl,
  type Namespace,
} from "@plugins/infra/plugins/namespace/core";
import {
  classifyFrameUrl,
  fitDocument,
  mintNonce,
  reportedInput,
  reportedFit,
  FIT_LINE_HIDE_MESSAGE,
} from "../../core";
import {
  connectFrame,
  FrameChannelClosedError,
  type FrameChannel,
} from "../internal/channel";
import type {
  PickLocation,
  PickRect,
} from "@plugins/primitives/plugins/embed/plugins/frame/plugins/agent/core";
import { formatElementDescriptor } from "@plugins/primitives/plugins/ui-context/core";
import {
  registerPickableFrame,
  type PickableFrame,
} from "@plugins/primitives/plugins/ui-context/web";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { announceFrameInput } from "@plugins/primitives/plugins/dom/plugins/auto-scroll/plugins/reader-input/web";
import { SIZE_PENDING_ATTR } from "@plugins/primitives/plugins/dom/plugins/element-size/web";

// THE ONE FILE that renders an <iframe>. Every frame in the app is one of the
// components below, and the `frame/no-raw-frame` lint rejects an <iframe> (or
// <frame>, <object>, <embed>) anywhere else. `allow-same-origin` is spelled
// here alone, and only for a URL this file built or classified itself: the
// content host (`ContentFrame`) or another site (`ForeignFrame`) — never an
// app origin. Trust boundaries, Phase 3: research/2026-10-29-global-content-isolation.md.

/** The layout props every frame passes through to its <iframe>. */
interface FrameBoxProps {
  title: string;
  className?: string;
  style?: CSSProperties;
  width?: number;
  height?: number;
  loading?: "lazy" | "eager";
  "aria-hidden"?: boolean;
  tabIndex?: number;
  ref?: Ref<HTMLIFrameElement>;
}

/**
 * The event a {@link ContentFrame}'s element fires (bubbling) when the reader
 * moves, presses, scrolls or types inside it — pointer and key events inside
 * a frame never reach its parent document.
 */
export const FRAME_ACTIVITY_EVENT = "equin-frame-activity";

/** Where a content document was when an element was picked in it. */
export type FrameLocation = PickLocation;

/** How a pick inside a content frame names its document (`<in-frame>`). */
export interface FramePickDocument {
  /** The document as its host names it (a prototype's `proto-…?picks#scene`). */
  document: string;
  /** Its state, when the reference cannot carry it (a raw `#…`). */
  fragment?: string;
}

/** A box in a frame's document, in this page's viewport px — through the
 *  frame's own box, border and any CSS scale on it, clipped to the frame. */
function toPageRect(frame: HTMLIFrameElement, r: PickRect): DOMRect {
  const box = frame.getBoundingClientRect();
  const sx = frame.offsetWidth > 0 ? box.width / frame.offsetWidth : 1;
  const sy = frame.offsetHeight > 0 ? box.height / frame.offsetHeight : 1;
  const left = Math.max(box.left, box.left + (frame.clientLeft + r.x) * sx);
  const top = Math.max(box.top, box.top + (frame.clientTop + r.y) * sy);
  const right = Math.min(
    box.right,
    box.left + (frame.clientLeft + r.x + r.width) * sx,
  );
  const bottom = Math.min(
    box.bottom,
    box.top + (frame.clientTop + r.y + r.height) * sy,
  );
  return new DOMRect(
    left,
    top,
    Math.max(0, right - left),
    Math.max(0, bottom - top),
  );
}

/** A frame closing mid-request is an expected end; anything else is loud. */
function unlessClosed(p: Promise<unknown>): void {
  p.catch((err: unknown) => {
    if (err instanceof FrameChannelClosedError) return;
    throw err;
  });
}

/**
 * The element picker's way into a content document: while the picker is
 * armed, the document's agent picks for itself (`startPick`) and its events
 * become the picker's — boxes mapped into this page, the target spelled by
 * the ui-context formatter (never by the content), the document named by
 * `nameDocument`.
 */
function pickableOver(
  frame: HTMLIFrameElement,
  channel: FrameChannel,
  nameDocument: (location: FrameLocation) => FramePickDocument,
): PickableFrame {
  return {
    start(handlers, mod) {
      const stopEvents = channel.onPick((event) => {
        if (event.event === "pickHover") {
          handlers.onHover(
            event.hover && {
              rect: toPageRect(frame, event.hover.rect),
              target: event.hover.target,
            },
          );
        } else if (event.event === "pickDone") {
          handlers.onPick({
            ...nameDocument(event.location),
            element: formatElementDescriptor(event.target),
            ...(event.selector ? { selector: event.selector } : {}),
          });
        } else {
          handlers.onCancel();
        }
      });
      unlessClosed(channel.request({ op: "startPick", mod }));
      return () => {
        stopEvents();
        unlessClosed(channel.request({ op: "stopPick" }));
      };
    },
  };
}

/** The sandbox a content document runs in: its own origin, never `top`'s. */
const CONTENT_SANDBOX =
  "allow-scripts allow-same-origin allow-forms allow-popups allow-modals";

/**
 * {@link ContentUrl} of `content` over the subtree's transport — the URL a
 * {@link ContentFrame} takes (`ready`), or why it cannot show here.
 */
export function useContentUrl(content: ContentPath): ContentUrl {
  return contentUrlOver(useTransport(), content);
}

/**
 * Untrusted CONTENT — a document an `access: { content }` route serves (an
 * agent-written prototype) — on the content host (`<item>.content.localhost`),
 * one origin per piece of content, never the app's: it can reach neither the
 * app's APIs as the owner nor `top`. `src` comes only from `useContentUrl` /
 * `contentUrlOver` (a {@link ReadyContentUrl}). The parent talks to it over
 * `onChannel` — the frame agent's channel, a new one per loaded document,
 * closed when the next document loads or the frame unmounts — and hears the
 * reader's activity inside it as {@link FRAME_ACTIVITY_EVENT}.
 */
export function ContentFrame({
  src,
  onChannel,
  onLoad,
  pickDocument,
  pickable = true,
  ...box
}: FrameBoxProps & {
  src: ReadyContentUrl;
  /** The loaded document's channel. */
  onChannel?: (channel: FrameChannel, frame: HTMLIFrameElement) => void;
  onLoad?: (frame: HTMLIFrameElement) => void;
  /**
   * How an element picked inside this frame names its document. Defaults to
   * the document's URL as it is at the pick.
   */
  pickDocument?: (location: FrameLocation) => FramePickDocument;
  /** `false` while nobody sees the frame (a probe, a document loading behind
   *  the one shown): it takes no part in picking. May turn true later. */
  pickable?: boolean;
}) {
  const channel = useRef<FrameChannel | null>(null);
  // The loaded document, while it is the frame's: what a pick registers over.
  const loaded = useRef<{
    frame: HTMLIFrameElement;
    channel: FrameChannel;
    origin: string;
  } | null>(null);
  const unregisterPick = useRef<(() => void) | null>(null);
  const pickDocumentRef = useLatestRef(pickDocument);
  const pickableRef = useLatestRef(pickable);
  // Registered exactly while a document is loaded AND the frame is pickable.
  const syncPickable = useLatestRef(() => {
    unregisterPick.current?.();
    unregisterPick.current = null;
    const doc = loaded.current;
    if (!doc || !pickableRef.current) return;
    unregisterPick.current = registerPickableFrame(
      doc.frame,
      pickableOver(
        doc.frame,
        doc.channel,
        (at) =>
          pickDocumentRef.current?.(at) ?? {
            document: doc.origin + at.pathname + at.search + at.hash,
          },
      ),
    );
  });
  useEffect(() => syncPickable.current(), [pickable, syncPickable]);
  useEffect(
    () => () => {
      unregisterPick.current?.();
      channel.current?.close();
    },
    [],
  );
  return (
    <iframe
      {...box}
      src={src.url}
      sandbox={CONTENT_SANDBOX}
      onLoad={(e) => {
        const frame = e.currentTarget;
        channel.current?.close();
        const ch = connectFrame(frame, src.url);
        channel.current = ch;
        // Input inside the frame never reaches this document: re-announced
        // on the frame element, bubbling, for whoever watches for activity.
        ch.onActivity(() =>
          frame.dispatchEvent(
            new Event(FRAME_ACTIVITY_EVENT, { bubbles: true }),
          ),
        );
        loaded.current = {
          frame,
          channel: ch,
          origin: new URL(src.url, window.location.href).origin,
        };
        syncPickable.current();
        onChannel?.(ch, frame);
        onLoad?.(frame);
      }}
    />
  );
}

/**
 * A page of ANOTHER SITE someone pasted (a video, a map): framed as that
 * site, on its own origin — which is why it may keep `allow-same-origin` (its
 * player needs its own storage). A URL that is not another site — an equin
 * page, the content host, this computer, a non-web scheme — is never framed:
 * `refused(reason)` renders instead (`classifyFrameUrl`).
 */
export function ForeignFrame({
  url,
  allow,
  allowFullScreen,
  refused,
  ...box
}: FrameBoxProps & {
  url: string;
  /** The Permissions Policy (`allow`) the embedded player asks for. */
  allow?: string;
  allowFullScreen?: boolean;
  refused: (reason: string) => ReactNode;
}) {
  const verdict = classifyFrameUrl(url);
  if (verdict.kind === "refused") return refused(verdict.reason);
  return (
    <iframe
      {...box}
      src={verdict.url}
      allow={allow}
      allowFullScreen={allowFullScreen}
      sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox allow-presentation"
    />
  );
}

/** What an {@link InlineFrame}'s document may do — never `allow-same-origin`. */
export type InlineFrameAllowance =
  "scripts" | "popups" | "popups-to-escape-sandbox" | "forms" | "modals";

/**
 * The colour scheme an {@link InlineFrame}'s document is drawn in — what its
 * `prefers-color-scheme` answers. A frame's document otherwise inherits the
 * app's (the `<iframe>` element's own used scheme), so a document drawn on the
 * caller's light ground would, in a dark app, follow its own dark rules
 * (near-white text) onto that light ground. The caller paints the ground, so
 * the caller names the scheme that matches it.
 */
export type InlineFrameScheme = "light" | "dark";

/**
 * A line in a fitted document, read as it lays out: `at` is an index into
 * the frame's `html` where an element starts, and `onTop` hears that line's
 * top in the document (CSS px) each time it changes — `"none"` when the
 * parsed document lays out nothing after it — the place a caller clamping
 * the frame cuts it. `hidden`: everything after the line is hidden
 * (`visibility: hidden` inside the document: still laid out, so no height
 * moves, but never painted, focused, found or read) — what a clamp resting
 * at the line cuts, which clipping alone leaves reachable by Tab and Find.
 * Mail's quoted history is folded under one frame of the whole body this
 * way: a peek at that line, so "…" only unfolds — never a second document
 * whose height is not known yet.
 */
export interface InlineFrameLine {
  at: number;
  onTop: (top: number | "none") => void;
  hidden: boolean;
}

/**
 * An HTML STRING (a host file previewed, a mail body) in an opaque origin: a
 * `srcdoc` sandbox WITHOUT `allow-same-origin`, so whatever it runs can
 * neither read nor reach the app. Scripts and the rest only as `allow` grants
 * them.
 *
 * `fit`: the frame is as tall as its document (it never scrolls itself — the
 * page around it does), for a document laid out in the page's flow (a mail
 * message among others). Its height comes from a reporter script admitted by
 * a per-document nonce (`fitDocument`): the markup's own scripts stay
 * blocked, so `fit` never takes the `scripts` allowance (tsc). The caller's
 * box gives the width; its height is the document's root, which `fitDocument`
 * sizes by its content whatever the markup's own rules say. A frame
 * that navigates away from its document is given it back (re-mounted): no
 * page but the caller's runs with the reporter's script allowance.
 */
export function InlineFrame(
  props: FrameBoxProps & {
    /** The scheme the document is drawn in ({@link InlineFrameScheme}). */
    scheme: InlineFrameScheme;
  } & (
      | { html: string; allow?: readonly InlineFrameAllowance[]; fit?: false }
      | {
          html: string;
          allow?: readonly Exclude<InlineFrameAllowance, "scripts">[];
          fit: true;
          /** A line whose top the document reports ({@link InlineFrameLine}). */
          line?: InlineFrameLine;
        }
    ),
) {
  if (props.fit === true) return <FittedInlineFrame {...props} />;
  const { html, allow = [], fit: _fit, scheme, style, ...box } = props;
  return (
    <iframe
      {...box}
      style={{ ...style, colorScheme: scheme }}
      srcDoc={html}
      sandbox={allow.map((a) => `allow-${a}`).join(" ")}
    />
  );
}

function FittedInlineFrame({
  html,
  allow = [],
  fit: _fit,
  line,
  scheme,
  style,
  ref: outerRef,
  ...box
}: FrameBoxProps & {
  html: string;
  scheme: InlineFrameScheme;
  allow?: readonly Exclude<InlineFrameAllowance, "scripts">[];
  fit: true;
  line?: InlineFrameLine;
}) {
  // A nonce per document: a markup that names one cannot have guessed it.
  // `generation` re-mints it — a new srcdoc — when the frame navigated away.
  const [generation, setGeneration] = useState(0);
  const lineAt = line?.at;
  const onLineTop = useLatestRef(line?.onTop);
  const doc = useMemo(
    () => (generation >= 0 ? fitDocument(html, mintNonce(), lineAt) : ""),
    [html, generation, lineAt],
  );
  const frame = useRef<HTMLIFrameElement | null>(null);
  const lineHidden = line?.hidden ?? false;
  // The document's hidden state is the parent's word: said again on every
  // change and on every load (a new srcdoc starts with nothing hidden).
  const sayHidden = () => {
    if (lineAt === undefined) return;
    frame.current?.contentWindow?.postMessage(
      { type: FIT_LINE_HIDE_MESSAGE, hidden: lineHidden },
      "*",
    );
  };
  const sayHiddenRef = useLatestRef(sayHidden);
  useEffect(() => sayHiddenRef.current(), [lineHidden, lineAt, sayHiddenRef]);
  // Loads seen of the current srcdoc: its own is the first; any later one is
  // the frame navigating itself (a link or refresh a caller let through),
  // and a page navigated in would run with this frame's sandbox — so the
  // document is put back.
  const loads = useRef<{ doc: string; count: number }>({ doc: "", count: 0 });
  const [height, setHeight] = useState<number | null>(null);
  useEffect(() => {
    function onMessage(e: MessageEvent) {
      // Only this frame's document (an opaque origin: matched by its window).
      const el = frame.current;
      if (e.source === null || el === null || e.source !== el.contentWindow) {
        return;
      }
      const fit = reportedFit(e.data);
      if (fit !== null) {
        setHeight(fit.height);
        if (fit.line !== null) onLineTop.current?.(fit.line);
        return;
      }
      // Input inside the frame never reaches this document, and the frame
      // never scrolls itself: the scroller around it must hear the reader,
      // and a gesture that scrolls nothing must still bounce.
      const input = reportedInput(e.data);
      if (input !== null) announceFrameInput(el, input);
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [onLineTop]);
  return (
    <iframe
      {...box}
      ref={(el) => {
        frame.current = el;
        if (typeof outerRef === "function") outerRef(el);
        else if (outerRef) outerRef.current = el;
      }}
      srcDoc={doc}
      onLoad={() => {
        sayHidden();
        const seen = loads.current;
        if (seen.doc !== doc) {
          loads.current = { doc, count: 1 };
          return;
        }
        seen.count++;
        setGeneration((g) => g + 1);
      }}
      scrolling="no"
      // Not known until the document reports: a fold or swap moving towards
      // this frame holds instead of reading its 0 px as its size.
      {...{ [SIZE_PENDING_ATTR]: height === null ? "" : undefined }}
      style={{ ...style, colorScheme: scheme, height: height ?? 0 }}
      sandbox={["scripts", ...allow].map((a) => `allow-${a}`).join(" ")}
    />
  );
}

/**
 * A PDF the server serves (`application/pdf`, `nosniff`), in the browser's own
 * viewer — which a sandboxed frame cannot host, so it has none. Only an
 * {@link AssetPath} (resolved over the subtree's transport), never a URL, so
 * nothing but a served asset is framed unsandboxed.
 */
export function PdfFrame({
  asset,
  unloaded,
  ...box
}: FrameBoxProps & {
  asset: AssetPath;
  /** What shows while the asset loads, or why it cannot. */
  unloaded: (src: Exclude<AssetSrc, { kind: "ready" }>) => ReactNode;
}) {
  const src = useAssetSrc(asset);
  if (src.kind !== "ready") return unloaded(src);
  return <iframe {...box} src={src.src} />;
}

/**
 * The APP ITSELF — reviewed code — at an in-app path: on this page's own
 * origin, or on another namespace's (a worktree's preview). Unsandboxed: it is
 * the app, and a same-origin sandbox would add nothing. Takes a namespace and a
 * path, never a URL, so it cannot frame anything but an equin app.
 */
export function AppFrame({
  namespace,
  path,
  ...box
}: FrameBoxProps & {
  /** Another namespace's app; absent = this page's own origin. */
  namespace?: Namespace;
  /** An in-app path (`/agents/c/1?embed=1`). */
  path: string;
}) {
  // Another namespace is served by the same gateway as this page.
  const port = usePagePort();
  if (!path.startsWith("/") || path.startsWith("//")) {
    throw new Error(`AppFrame: path must be an in-app path — got "${path}"`);
  }
  return (
    <iframe
      {...box}
      src={namespace === undefined ? path : namespaceUrl(namespace, path, port)}
    />
  );
}
