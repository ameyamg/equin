import { useEffect, useRef, useState } from "react";
import { useLatestRef } from "@plugins/primitives/plugins/latest-ref/web";
import { nativeWebSocket } from "@plugins/primitives/plugins/networking/plugins/request-guard/web";
import type { ReconnectingWsData } from "./use-reconnecting-ws";
import type { PerTabSocket } from "./per-tab-socket";
import { UNAVAILABLE_SOCKET } from "./per-tab-socket";
import { useTransport } from "./transport";
import { publishWsStatus } from "./ws-status-bus";
import { wsUrl } from "./ws-url";

/** Why a one-shot socket ended without its caller closing it. */
export interface OneShotWsLost {
  /** The close code (1006 when the connection dropped or never opened). */
  code: number;
  reason: string;
  /** Whether the socket had opened before it was lost. */
  opened: boolean;
}

export interface OneShotWsOptions {
  /** The socket's path on the subtree's server, as `useReconnectingWebSocket`'s. */
  path: string;
  /**
   * The socket is opened when this turns true and closed when it turns false.
   * One socket per true run: a lost one is never reopened behind the caller.
   */
  enabled: boolean;
  /**
   * The server-side session this socket is for (default 0). A new value
   * closes the socket and opens one for the new session — how a caller that
   * decided to start over after a loss (`onLost`) says so. Never changed
   * behind the caller: a socket is still never reopened on its own.
   */
  session?: number;
  binaryType?: BinaryType;
  onOpen?: (ws: WebSocket) => void;
  onMessage: (ev: MessageEvent) => void;
  /**
   * The socket closed, or never opened, without the caller asking — the
   * server ended it, the link dropped, the server restarted. Called at most
   * once per socket. Whatever the session held on the server is gone: the
   * caller surfaces it. A caller whose protocol has a last message (`done`)
   * calls `close()` on it, so the server's own close after it is not a loss.
   */
  onLost: (lost: OneShotWsLost) => void;
}

export interface OneShotWsHandle {
  /** Sends now, or once the socket opens (after `onOpen`'s own sends). */
  send: (data: ReconnectingWsData) => void;
  /** Ends the socket on the caller's terms: `onLost` is never called after. */
  close: () => void;
}

const SEND_QUEUE_LIMIT = 1000;

/**
 * A per-tab socket for one server-side session — a socket whose loss cannot
 * be repaired by reconnecting, because what the server held for it (a speech
 * session's audio, a stream's position) died with it. Where
 * `useReconnectingWebSocket` reconnects on any close and replays `onOpen`
 * (right for a feed the server can serve again from nothing), this one
 * reports the close through `onLost` and stays closed.
 *
 * Under a transport no URL reaches (`servesUrls: false`, an in-browser
 * server) nothing is opened and the hook answers `unavailable`
 * ({@link PerTabSocket}).
 */
export function useOneShotWebSocket(
  opts: OneShotWsOptions,
): PerTabSocket<OneShotWsHandle> {
  const handleRef = useRef<OneShotWsHandle | null>(null);
  const [available] = useState(
    () => ({ kind: "available", handle: handleRef }) as const,
  );
  const optsRef = useLatestRef(opts);
  const { servesUrls } = useTransport();
  const url = wsUrl(opts.path);

  useEffect(() => {
    if (!opts.enabled || !servesUrls) return;
    // Past the page request guard: this socket IS a sanctioned channel.
    const ws = nativeWebSocket(url);
    const { binaryType } = optsRef.current;
    if (binaryType !== undefined) ws.binaryType = binaryType;
    const queue: ReconnectingWsData[] = [];
    // Set once the caller closes or the socket is lost: nothing is
    // delivered after either.
    let ended = false;
    let opened = false;
    publishWsStatus({ url, status: "connecting" });

    ws.addEventListener("open", () => {
      if (ended) return;
      opened = true;
      publishWsStatus({ url, status: "open" });
      optsRef.current.onOpen?.(ws);
      for (const msg of queue.splice(0)) ws.send(msg);
    });
    ws.addEventListener("message", (ev) => {
      if (!ended) optsRef.current.onMessage(ev);
    });
    ws.addEventListener("close", (ev) => {
      publishWsStatus({ url, status: "closed" });
      if (ended) return;
      ended = true;
      optsRef.current.onLost({ code: ev.code, reason: ev.reason, opened });
    });
    // An `error` is always followed by `close`, which reports it.

    const end = (): void => {
      if (ended) return;
      ended = true;
      queue.length = 0;
      ws.close(1000);
    };
    handleRef.current = {
      send(data) {
        if (ended) return;
        if (ws.readyState === WebSocket.OPEN) ws.send(data);
        else if (queue.length < SEND_QUEUE_LIMIT) queue.push(data);
        else {
          throw new Error(
            `useOneShotWebSocket("${optsRef.current.path}"): ${SEND_QUEUE_LIMIT} messages queued before the socket opened`,
          );
        }
      },
      close: end,
    };

    return () => {
      end();
      handleRef.current = null;
    };
    // Re-runs only on url/enabled/session/servesUrls — every other opt is
    // read live.
  }, [url, opts.enabled, opts.session, servesUrls]);

  return servesUrls ? available : UNAVAILABLE_SOCKET;
}
