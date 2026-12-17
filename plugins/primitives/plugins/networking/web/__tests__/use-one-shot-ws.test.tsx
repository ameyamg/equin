/**
 * A one-shot socket never reconnects: a close its caller did not ask for is
 * reported once through `onLost`, and a close the caller asked for (or an
 * unmount / disable) is not.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, renderHook } from "@testing-library/react";
import { useOneShotWebSocket, type OneShotWsLost } from "../use-one-shot-ws";
import { testTransport, transportWrapper } from "../testing";

class FakeSocket extends EventTarget {
  static all: FakeSocket[] = [];
  readyState: number = WebSocket.CONNECTING;
  binaryType: BinaryType = "blob";
  readonly sent: unknown[] = [];
  closedWith: number | null = null;
  constructor(readonly url: string) {
    super();
    FakeSocket.all.push(this);
  }
  send(data: unknown): void {
    if (this.readyState !== WebSocket.OPEN) throw new Error("not open");
    this.sent.push(data);
  }
  close(code = 1005): void {
    this.closedWith = code;
    this.serverClose(code);
  }
  open(): void {
    this.readyState = WebSocket.OPEN;
    this.dispatchEvent(new Event("open"));
  }
  serverSend(data: string): void {
    this.dispatchEvent(new MessageEvent("message", { data }));
  }
  serverClose(code: number, reason = ""): void {
    if (this.readyState === WebSocket.CLOSED) return;
    this.readyState = WebSocket.CLOSED;
    this.dispatchEvent(new CloseEvent("close", { code, reason }));
  }
}

const RealWebSocket = globalThis.WebSocket;

beforeEach(() => {
  FakeSocket.all = [];
  const Fake = Object.assign(FakeSocket, {
    CONNECTING: 0,
    OPEN: 1,
    CLOSING: 2,
    CLOSED: 3,
  });
  globalThis.WebSocket = Fake as unknown as typeof WebSocket;
});
afterEach(() => {
  globalThis.WebSocket = RealWebSocket;
});

function mount(enabled = true) {
  const lost: OneShotWsLost[] = [];
  const messages: string[] = [];
  const onOpen = vi.fn((ws: WebSocket) => ws.send("open"));
  const hook = renderHook(
    ({ on }: { on: boolean }) =>
      useOneShotWebSocket({
        path: "/ws/session",
        enabled: on,
        onOpen,
        onMessage: (ev) => messages.push(String(ev.data)),
        onLost: (l) => lost.push(l),
      }),
    {
      initialProps: { on: enabled },
      wrapper: transportWrapper(testTransport()),
    },
  );
  return { hook, lost, messages, onOpen };
}

describe("useOneShotWebSocket", () => {
  it("reports a server close as lost and never reopens", () => {
    vi.useFakeTimers();
    const { lost, onOpen } = mount();
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() => ws.serverClose(1000, "speech session ended"));
    expect(lost).toEqual([
      { code: 1000, reason: "speech session ended", opened: true },
    ]);
    act(() => {
      vi.advanceTimersByTime(60_000);
    });
    expect(FakeSocket.all).toHaveLength(1);
    expect(onOpen).toHaveBeenCalledTimes(1);
    vi.useRealTimers();
  });

  it("reports a socket that never opened as lost", () => {
    const { lost } = mount();
    act(() => FakeSocket.all[0]!.serverClose(1006));
    expect(lost).toEqual([{ code: 1006, reason: "", opened: false }]);
  });

  it("queues sends until open, after onOpen's own", () => {
    const { hook } = mount();
    const ws = FakeSocket.all[0]!;
    hook.result.current.current!.send("audio");
    act(() => ws.open());
    expect(ws.sent).toEqual(["open", "audio"]);
  });

  it("is not lost when the caller closes it, even on the server's close after", () => {
    const { hook, lost, messages } = mount();
    const ws = FakeSocket.all[0]!;
    act(() => ws.open());
    act(() => ws.serverSend("done"));
    hook.result.current.current!.close();
    act(() => ws.serverSend("late"));
    act(() => ws.serverClose(1000));
    expect(messages).toEqual(["done"]);
    expect(lost).toEqual([]);
    expect(ws.closedWith).toBe(1000);
  });

  it("is not lost when disabled or unmounted, and opens a new socket per enabled run", () => {
    const { hook, lost } = mount();
    act(() => FakeSocket.all[0]!.open());
    hook.rerender({ on: false });
    expect(FakeSocket.all[0]!.readyState).toBe(WebSocket.CLOSED);
    hook.rerender({ on: true });
    expect(FakeSocket.all).toHaveLength(2);
    hook.unmount();
    expect(FakeSocket.all[1]!.readyState).toBe(WebSocket.CLOSED);
    expect(lost).toEqual([]);
  });
});
