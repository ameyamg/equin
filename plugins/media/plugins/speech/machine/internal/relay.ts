import type { ServerWebSocket } from "bun";
import type {
  WsData,
  WsHandler,
} from "@plugins/framework/plugins/server-core/core";
import {
  SPEECH_WS_PATH,
  SpeechClientMessageSchema,
  type SpeechHostMessage,
} from "../../core";
import {
  ensureSpeechHost,
  speechSocketPath,
  SpeechUnavailableError,
} from "./host";

/**
 * The backend's relay for one speech session: the page's socket (through the
 * gateway) ⇄ one socket to this backend's speech host over its Unix socket.
 * Messages pass through untouched — JSON stays text, PCM stays binary — so
 * the wire (`core/protocol.ts`) is spoken end to end. The relay reads only
 * the first message (`open`, for its engine), and speaks only `error`: when
 * there is no host to reach.
 */

type Client = ServerWebSocket<WsData>;

interface Relay {
  host: WebSocket | null;
  /** Client messages received before the host socket opened, in order. */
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
  host.onclose = () => {
    relay.host = null;
    if (relay.closed) return;
    relay.closed = true;
    ws.close(1000, "speech session ended");
  };
  host.onerror = () => {
    // Followed by `close`; say why on the page's socket first.
    fail(ws, relay, new Error("The speech host's socket failed."));
  };
}

/** The first message names the engine the host must run. */
function start(ws: Client, relay: Relay, first: string): void {
  relay.started = true;
  let engine: string;
  try {
    const msg = SpeechClientMessageSchema.parse(JSON.parse(first));
    if (msg.t !== "open") throw new Error(`expected open, got ${msg.t}`);
    engine = msg.engine;
  } catch (err) {
    fail(ws, relay, err);
    return;
  }
  ensureSpeechHost(engine).then(
    () => {
      if (!relay.closed) connect(ws, relay);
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
