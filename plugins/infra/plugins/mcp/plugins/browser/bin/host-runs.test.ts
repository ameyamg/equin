import { describe, expect, test } from "bun:test";
import { awaitHostRun, peekHostRun, startHostRun } from "./host-runs";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const noBug = (err: unknown) => {
  throw new Error(`unexpected bug: ${String(err)}`);
};

describe("host runs", () => {
  test("a wait the caller aborts leaves the run going; a later wait gets its outcome", async () => {
    const work = deferred<string>();
    let setPhase!: (p: string) => void;
    const id = startHostRun<string>({
      prefix: "t",
      conversationId: "conv-a",
      caller: { title: "x" },
      phase: "starting",
      work: (phase) => {
        setPhase = phase;
        return work.promise;
      },
      onBug: noBug,
    });
    // The work starts once the run is listed (a microtask later).
    await Promise.resolve();
    expect(peekHostRun(id, "conv-a")?.phase).toBe("starting");
    await Promise.resolve();
    setPhase("capturing");
    expect(peekHostRun(id, "conv-a")).toMatchObject({
      phase: "capturing",
      ended: false,
    });

    const stop = new AbortController();
    const first = awaitHostRun<string>(id, "conv-a", stop.signal);
    stop.abort();
    expect(await first).toEqual({ kind: "aborted" });

    const second = awaitHostRun<string>(
      id,
      "conv-a",
      new AbortController().signal,
    );
    work.resolve("png");
    expect(await second).toEqual({
      kind: "ended",
      outcome: { ok: true, value: "png" },
      caller: { title: "x" },
    });
    expect(peekHostRun(id, "conv-a")?.ended).toBe(true);
  });

  test("an already-aborted wait on an ended run still answers its outcome", async () => {
    const id = startHostRun<number>({
      prefix: "t",
      conversationId: "conv-a",
      caller: null,
      phase: "starting",
      work: async () => 7,
      onBug: noBug,
    });
    await awaitHostRun(id, "conv-a", new AbortController().signal);
    const stop = new AbortController();
    stop.abort();
    expect(await awaitHostRun<number>(id, "conv-a", stop.signal)).toEqual({
      kind: "ended",
      outcome: { ok: true, value: 7 },
      caller: null,
    });
  });

  test("the work's own failure is the outcome", async () => {
    const id = startHostRun<never>({
      prefix: "t",
      conversationId: "conv-a",
      caller: null,
      phase: "starting",
      work: async () => {
        throw new Error("never painted");
      },
      onBug: noBug,
    });
    expect(
      await awaitHostRun(id, "conv-a", new AbortController().signal),
    ).toEqual({
      kind: "ended",
      outcome: { ok: false, error: "never painted" },
      caller: null,
    });
  });

  test("work that sets its phase at once is fine", async () => {
    const id = startHostRun<number>({
      prefix: "t",
      conversationId: "conv-a",
      caller: null,
      phase: "starting",
      work: (setPhase) => {
        setPhase("at once");
        return Promise.resolve(2);
      },
      onBug: noBug,
    });
    const ended = await awaitHostRun<number>(
      id,
      "conv-a",
      new AbortController().signal,
    );
    expect(ended).toMatchObject({ kind: "ended", outcome: { value: 2 } });
    expect(peekHostRun(id, "conv-a")?.phase).toBe("at once");
  });

  test("another conversation's run, or an unknown id, reads as none", async () => {
    const id = startHostRun<number>({
      prefix: "t",
      conversationId: "conv-a",
      caller: null,
      phase: "starting",
      work: async () => 1,
      onBug: noBug,
    });
    expect(peekHostRun(id, "conv-b")).toBeNull();
    expect(
      await awaitHostRun(id, "conv-b", new AbortController().signal),
    ).toBeNull();
    expect(peekHostRun("t-0-none", "conv-a")).toBeNull();
  });
});
