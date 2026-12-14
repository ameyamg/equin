import { expect, test } from "bun:test";
import type { DepRow, DepState } from "@plugins/infra/plugins/deps/core";
import { combine } from "./use-speech-setup";

const engine = { deps: ["py", "model"], sizeHint: "≈2.8 GB" } as const;

function row(
  id: string,
  state: DepState,
  kept: boolean,
  sizeHint: string,
): DepRow {
  return {
    id,
    owner: "media/speech",
    description: "",
    sizeHint,
    kind: "test",
    source: "test",
    updates: { kind: "none", reason: "test" },
    kept,
    state,
  };
}

const ready: DepState = {
  kind: "ready",
  identity: "x",
  bytes: 1,
  lastUsed: null,
};
const absent: DepState = { kind: "absent" };

test("never set up: an opt-in for the whole engine", () => {
  expect(
    combine(
      [
        row("py", absent, false, "≈300 MB"),
        row("model", absent, false, "≈2.5 GB"),
      ],
      engine,
    ),
  ).toEqual({ kind: "absent", sizeHint: "≈2.8 GB", update: false });
});

test("set up before, then an upgrade moved the env: an update of what is missing", () => {
  expect(
    combine(
      [
        row("py", absent, true, "≈300 MB"),
        row("model", ready, true, "≈2.5 GB"),
      ],
      engine,
    ),
  ).toEqual({ kind: "absent", sizeHint: "≈300 MB", update: true });
});

test("installed: ready", () => {
  expect(
    combine(
      [row("py", ready, true, "≈300 MB"), row("model", ready, true, "≈2.5 GB")],
      engine,
    ),
  ).toEqual({ kind: "ready" });
});
