/**
 * The speak session over a fake socket and a fake audio clock: sentences are
 * sent as `say`, played as their audio arrives, reported as they end; a stop
 * silences at once and ignores the host's stale audio until `stopped`; a
 * session lost before it was ready is an error, a working one whose link
 * dropped opens one new session on the same playback.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import {
  testTransport,
  transportWrapper,
} from "@plugins/primitives/plugins/networking/web/testing";
import { SPEECH_PROTOCOL } from "../../core";
import { FakeAudio, frame } from "./fake-audio";

const audios: FakeAudio[] = [];

vi.mock(
  "@plugins/primitives/plugins/dom/plugins/audio-context/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    openAudioContext: (opts: AudioContextOptions) => {
      const ctx = new FakeAudio(opts.sampleRate ?? 48_000);
      audios.push(ctx);
      return {
        ctx,
        closed: false,
        requestResume: () => Promise.resolve({ kind: "running" }),
        close: () => {},
      };
    },
  }),
);

const { useSpeakSession } = await import("../internal/use-speak-session");

class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  binaryType: BinaryType = "blob";
  readonly sent: unknown[] = [];
  constructor(readonly url: string) {
    super();
    FakeSocket.all.push(this);
  }
  send(data: unknown): void {
    if (this.readyState !== WebSocket.OPEN) throw new Error("not open");
    this.sent.push(data);
  }
  close(code = 1005): void {
    this.serverClose(code);
  }
  open(): void {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }
  json(msg: object): void {
    this.dispatchEvent(
      new MessageEvent("message", { data: JSON.stringify(msg) }),
    );
  }
  audio(pcm: Int16Array): void {
    this.dispatchEvent(new MessageEvent("message", { data: pcm.buffer }));
  }
  serverClose(code: number, reason = ""): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }
  messages(): unknown[] {
    return this.sent.map((m) => JSON.parse(String(m)) as unknown);
  }
}

const RealWebSocket = globalThis.WebSocket;
const RATE = 24_000;

beforeEach(() => {
  FakeSocket.all = [];
  audios.length = 0;
  globalThis.WebSocket = Object.assign(FakeSocket, {
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
  }) as unknown as typeof WebSocket;
});
afterEach(() => {
  globalThis.WebSocket = RealWebSocket;
  vi.useRealTimers();
});

function mount() {
  const played: string[] = [];
  const hook = renderHook(
    ({ pace }: { pace: number }) =>
      useSpeakSession({
        voice: "phonon-en-reuben",
        pace,
        onPlayed: (s) => played.push(s.text),
      }),
    {
      wrapper: transportWrapper(testTransport()),
      initialProps: { pace: 1 },
    },
  );
  return { hook, played };
}

/** Starts a session and brings it to `ready`; returns its socket and clock. */
function ready(hook: ReturnType<typeof mount>["hook"]) {
  act(() => hook.result.current.start());
  const ws = FakeSocket.all[0]!;
  act(() => ws.open());
  act(() => ws.json({ t: "warming" }));
  expect(hook.result.current.state.kind).toBe("warming");
  act(() => ws.json({ t: "ready", sampleRate: RATE }));
  return { ws, audio: audios[0]! };
}

describe("useSpeakSession", () => {
  it("opens for a voice, at the voice's rate, and loads nothing before start()", () => {
    const { hook } = mount();
    expect(FakeSocket.all).toHaveLength(0);
    expect(audios).toHaveLength(0);
    const { ws, audio } = ready(hook);
    expect(audio.sampleRate).toBe(RATE);
    expect(ws.messages()[0]).toEqual({
      t: "open",
      protocol: SPEECH_PROTOCOL,
      capability: "speak",
      voice: "phonon-en-reuben",
    });
    expect(hook.result.current.state).toEqual({
      kind: "ready",
      now: null,
      waiting: [],
      stalled: false,
      reconnecting: false,
    });
  });

  it("says sentences, plays each as its audio arrives and reports it played", () => {
    const { hook, played } = mount();
    // Said in the same click as start(), before the socket even exists:
    // queued, sent after `open`.
    let a = "";
    act(() => {
      hook.result.current.start();
      a = hook.result.current.say("Sure, I'm on it.");
    });
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() => ws.json({ t: "ready", sampleRate: RATE }));
    let b = "";
    act(() => {
      b = hook.result.current.say("It failed.");
    });
    expect(ws.messages().slice(1)).toEqual([
      { t: "say", id: a, text: "Sure, I'm on it." },
      { t: "say", id: b, text: "It failed." },
    ]);
    const audio = audios[0]!;
    act(() => {
      ws.json({ t: "started", id: a });
      ws.audio(frame(160, RATE));
      ws.json({ t: "spoken", id: a });
      ws.json({ t: "started", id: b });
      ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: b });
    });
    const state = hook.result.current.state;
    expect(state.kind === "ready" && state.now).toEqual({
      id: a,
      text: "Sure, I'm on it.",
      playedMs: 0,
      durationMs: 160,
      pace: 1,
    });
    expect(state.kind === "ready" && state.waiting).toEqual([
      { id: b, text: "It failed." },
    ]);
    act(() => audio.advance(200));
    expect(played).toEqual(["Sure, I'm on it."]);
    act(() => audio.advance(500));
    expect(played).toEqual(["Sure, I'm on it.", "It failed."]);
  });

  it("stop silences at once, says what was heard, and ignores the host's stale audio until stopped", () => {
    const { hook, played } = mount();
    const { ws, audio } = ready(hook);
    let a = "";
    act(() => {
      a = hook.result.current.say("A long sentence.");
      hook.result.current.say("Queued behind it.");
    });
    act(() => {
      ws.json({ t: "started", id: a });
      ws.audio(frame(800, RATE));
    });
    act(() => audio.advance(220));
    let stopped: ReturnType<typeof hook.result.current.stop> | undefined;
    act(() => {
      stopped = hook.result.current.stop();
    });
    expect(stopped?.cut).toMatchObject({ id: a, text: "A long sentence." });
    expect(stopped?.cut?.playedMs).toBeCloseTo(200);
    expect(stopped?.dropped.map((s) => s.text)).toEqual(["Queued behind it."]);
    expect(ws.messages().at(-1)).toEqual({ t: "stop" });
    expect(audio.all.every((s) => s.stopped)).toBe(true);
    // Said right after the stop; the host's audio for `a` still in flight.
    let c = "";
    act(() => {
      c = hook.result.current.say("After the stop.");
    });
    act(() => {
      ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: a });
      ws.json({ t: "stopped" });
      ws.json({ t: "started", id: c });
      ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: c });
    });
    const state = hook.result.current.state;
    expect(state.kind === "ready" && state.now?.id).toBe(c);
    act(() => audio.advance(1000));
    expect(played).toEqual(["After the stop."]);
    // Only c's one frame was ever scheduled after the stop.
    expect(audio.all.filter((s) => !s.stopped)).toHaveLength(1);
  });

  it("shows a stall: a sentence owed and nothing playing", () => {
    vi.useFakeTimers();
    const { hook } = mount();
    const { ws, audio } = ready(hook);
    let a = "";
    act(() => {
      a = hook.result.current.say("Slow.");
    });
    act(() => {
      ws.json({ t: "started", id: a });
      ws.audio(frame(160, RATE));
    });
    act(() => audio.advance(300));
    act(() => {
      vi.advanceTimersByTime(300);
    });
    const state = hook.result.current.state;
    expect(state.kind === "ready" && state.stalled).toBe(true);
  });

  it("end() says the rest, then closes once heard", () => {
    const { hook, played } = mount();
    const { ws, audio } = ready(hook);
    let a = "";
    act(() => {
      a = hook.result.current.say("Bye.");
      hook.result.current.end();
    });
    expect(ws.messages().at(-1)).toEqual({ t: "finish" });
    act(() => {
      ws.json({ t: "started", id: a });
      ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: a });
      ws.json({ t: "done" });
    });
    expect(hook.result.current.state.kind).toBe("ending");
    act(() => audio.advance(200));
    expect(played).toEqual(["Bye."]);
    expect(hook.result.current.state.kind).toBe("idle");
    expect(ws.readyState).toBe(WebSocket.CLOSED);
  });

  it("a socket lost before the voice was ready is an error, never a new session", () => {
    const { hook } = mount();
    act(() => hook.result.current.start());
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() => ws.json({ t: "warming" }));
    act(() => ws.serverClose(1006));
    expect(hook.result.current.state).toMatchObject({
      kind: "error",
      error: "failed",
    });
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("a working session whose link dropped opens one new session: made sentences play on, the rest is said again", () => {
    const { hook, played } = mount();
    const { ws, audio } = ready(hook);
    let a = "";
    let b = "";
    let c = "";
    act(() => {
      a = hook.result.current.say("Made whole.");
      b = hook.result.current.say("Cut while made.");
      c = hook.result.current.say("Not started.");
    });
    act(() => {
      ws.json({ t: "started", id: a });
      ws.audio(frame(160, RATE));
      ws.json({ t: "spoken", id: a });
      ws.json({ t: "started", id: b });
      ws.audio(frame(80, RATE));
    });
    // The backend restarts: the link drops with no word from the host.
    act(() => ws.serverClose(1006));
    let state = hook.result.current.state;
    expect(state).toMatchObject({ kind: "ready", reconnecting: true });
    expect(FakeSocket.all).toHaveLength(2);
    // Said while the new session opens: queued behind what is said again.
    let d = "";
    act(() => {
      d = hook.result.current.say("Said meanwhile.");
    });
    const ws2 = FakeSocket.all[1]!;
    act(() => ws2.open());
    expect(ws2.messages()).toEqual([
      {
        t: "open",
        protocol: SPEECH_PROTOCOL,
        capability: "speak",
        voice: "phonon-en-reuben",
      },
      { t: "say", id: b, text: "Cut while made." },
      { t: "say", id: c, text: "Not started." },
      { t: "say", id: d, text: "Said meanwhile." },
    ]);
    act(() => ws2.json({ t: "ready", sampleRate: RATE }));
    state = hook.result.current.state;
    expect(state).toMatchObject({ kind: "ready", reconnecting: false });
    // The same playback: no second audio context.
    expect(audios).toHaveLength(1);
    act(() => {
      ws2.json({ t: "started", id: b });
      ws2.audio(frame(80, RATE));
      ws2.json({ t: "spoken", id: b });
      ws2.json({ t: "started", id: c });
      ws2.audio(frame(80, RATE));
      ws2.json({ t: "spoken", id: c });
      ws2.json({ t: "started", id: d });
      ws2.audio(frame(80, RATE));
      ws2.json({ t: "spoken", id: d });
    });
    act(() => audio.advance(3000));
    expect(played).toEqual([
      "Made whole.",
      "Cut while made.",
      "Not started.",
      "Said meanwhile.",
    ]);
  });

  it("a new session lost before it is ready is an error", () => {
    const { hook } = mount();
    const { ws } = ready(hook);
    act(() => ws.serverClose(1006));
    act(() => FakeSocket.all[1]!.serverClose(1006));
    expect(hook.result.current.state).toMatchObject({
      kind: "error",
      error: "failed",
    });
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("a host error is the session's error", () => {
    const { hook } = mount();
    act(() => hook.result.current.start());
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() =>
      ws.json({
        t: "error",
        kind: "needs-setup",
        message: "Phonon is not set up.",
      }),
    );
    expect(hook.result.current.state).toEqual({
      kind: "error",
      error: "needs-setup",
      message: "Phonon is not set up.",
    });
  });

  it("a new pace is heard from the next sentence on, and positions are heard time", () => {
    const { hook } = mount();
    const { ws, audio } = ready(hook);
    let a = "";
    let b = "";
    act(() => {
      a = hook.result.current.say("The first one.");
      b = hook.result.current.say("The second one.");
    });
    act(() => {
      ws.json({ t: "started", id: a });
      for (let i = 0; i < 5; i++) ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: a });
      ws.json({ t: "started", id: b });
      for (let i = 0; i < 6; i++) ws.audio(frame(80, RATE));
      ws.json({ t: "spoken", id: b });
    });
    act(() => audio.advance(100));
    hook.rerender({ pace: 1.5 });
    // a plays on at its pace…
    const state = hook.result.current.state;
    expect(state.kind === "ready" && state.now).toMatchObject({
      id: a,
      durationMs: 400,
    });
    // …and b, heard next, at the new one: 480 ms of voice in 320 ms.
    act(() => audio.advance(400 + 250));
    const next = hook.result.current.state;
    expect(next.kind === "ready" && next.now?.id).toBe(b);
    expect(next.kind === "ready" && next.now?.durationMs).toBeCloseTo(320, 0);
  });
});
