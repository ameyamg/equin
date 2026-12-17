import type { ServerWebSocket } from "bun";
import type {
  WsData,
  WsHandler,
} from "@plugins/framework/plugins/server-core/core";
import {
  SPEECH_WS_PATH,
  SpeechClientMessageSchema,
  speechEngine,
  type SpeechHostMessage,
  type SpeechHostOpen,
} from "../../core";
import {
  prepareSpeechSession,
  speechSocketPath,
  SpeechUnavailableError,
} from "./host";

/**
 * The backend's relay for one speech session: the page's socket (through the
 * gateway) ⇄ one socket to this backend's speech host over its Unix socket.
 * Messages pass through untouched — JSON stays text, PCM stays binary — so
 * the wire (`core/protocol.ts`) is spoken end to end. The relay reads only
 * the first message (`open`), which it sends the host as `SpeechHostOpen`
 * with the engine's model folder; it speaks only `error`: when there is no
 * host to reach, or the host's socket ends the session without a clean close
 * (the host died mid-session). It then closes the page's socket, which the
 * page reads as the session's end — never a cue to reconnect.
 */

type Client = ServerWebSocket<WsData>;

interface Relay {
  host: WebSocket | null;
  /**
   * Client messages received before the host socket opened, in order; the
   * first is the page's `open`, replaced by the host's once resolved.
   */
  pending: (string | Uint8Array<ArrayBuffer>)[];
  started: boolean;
  closed: boolean;
}

const relays = new WeakMap<Client, Relay>();

function sendError(ws: Client, err: unknown): void {
  const event: SpeechHostMessage =
    err instanceof SpeechUnavailableError
      ? { t: "error", kind: err.kind, message: err.message }
      : {
          t: "error",
          kind: "failed",
          message: err instanceof Error ? err.message : String(err),
        };
  ws.send(JSON.stringify(event));
}

function fail(ws: Client, relay: Relay, err: unknown): void {
  if (relay.closed) return;
  if (!(err instanceof SpeechUnavailableError && err.kind !== "failed")) {
    console.error("[speech] session failed:", err);
  }
  sendError(ws, err);
  relay.closed = true;
  ws.close(1000, "speech unavailable");
}

function connect(ws: Client, relay: Relay): void {
  const host = new WebSocket(
    `ws+unix://${speechSocketPath()}:${SPEECH_WS_PATH}`,
  );
  host.binaryType = "arraybuffer";
  relay.host = host;
  host.onopen = () => {
    for (const msg of relay.pending) host.send(msg);
    relay.pending = [];
  };
  host.onmessage = (e: MessageEvent<string | ArrayBuffer>) => {
    if (relay.closed) return;
    ws.send(typeof e.data === "string" ? e.data : new Uint8Array(e.data));
  };
  host.onclose = (e: CloseEvent) => {
    relay.host = null;
    if (relay.closed) return;
    if (e.code !== 1000) {
      // The host process died or dropped the session: say so, rather than
      // leave the page to guess from a bare close.
      fail(
        ws,
        relay,
        new Error(
          `The speech host ended the session (close ${e.code}${e.reason ? `: ${e.reason}` : ""}).`,
        ),
      );
      return;
    }
    relay.closed = true;
    ws.close(1000, "speech session ended");
  };
  host.onerror = () => {
    // Followed by `close`; say why on the page's socket first.
    fail(ws, relay, new Error("The speech host's socket failed."));
  };
}

/**
 * The first message names the engine: ready the host for it, then send the
 * host its `open` with the engine's model folder.
 */
function start(ws: Client, relay: Relay, first: string): void {
  relay.started = true;
  let open: Omit<SpeechHostOpen, "modelDir">;
  let engine: ReturnType<typeof speechEngine>;
  try {
    const msg = SpeechClientMessageSchema.parse(JSON.parse(first));
    if (msg.t !== "open") throw new Error(`expected open, got ${msg.t}`);
    engine = speechEngine(msg.engine);
    if (engine.capability !== msg.capability) {
      throw new Error(
        `engine "${engine.id}" does ${engine.capability}, not ${msg.capability}`,
      );
    }
    open = msg;
  } catch (err) {
    fail(ws, relay, err);
    return;
  }
  prepareSpeechSession(engine).then(
    ({ modelDir }) => {
      if (relay.closed) return;
      const hostOpen: SpeechHostOpen = { ...open, modelDir };
      relay.pending[0] = JSON.stringify(hostOpen);
      connect(ws, relay);
    },
    (err: unknown) => fail(ws, relay, err),
  );
}

export const speechRelay: WsHandler = {
  open(ws) {
    relays.set(ws, { host: null, pending: [], started: false, closed: false });
  },
  message(ws, raw) {
    const relay = relays.get(ws);
    if (!relay || relay.closed) return;
    const msg = typeof raw === "string" ? raw : new Uint8Array(raw);
    const host = relay.host;
    if (host && host.readyState === WebSocket.OPEN) {
      host.send(msg);
      return;
    }
    relay.pending.push(msg);
    if (!relay.started) {
      if (typeof msg !== "string") {
        fail(ws, relay, new Error("A speech session starts with `open`."));
        return;
      }
      start(ws, relay, msg);
    }
  },
  close(ws) {
    const relay = relays.get(ws);
    if (!relay) return;
    relays.delete(ws);
    relay.closed = true;
    relay.host?.close(1000, "client left");
  },
};
