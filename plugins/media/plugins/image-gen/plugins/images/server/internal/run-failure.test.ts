import { expect, test } from "bun:test";
import { ReferenceGoneError, runFailure, type RunStage } from "./run-failure";

const live = () => new AbortController().signal;
const fired = () => AbortSignal.abort();

function failure(
  stage: RunStage,
  err: unknown,
  opts: { signal?: AbortSignal; timeout?: AbortSignal } = {},
) {
  return runFailure({
    err,
    stage,
    signal: opts.signal ?? live(),
    timeout: opts.timeout ?? live(),
    timeoutMs: 110_000,
  });
}

test("a reference deleted before the run is the user's race: invalid-request, never charged, no bug", () => {
  expect(
    failure({ at: "references" }, new ReferenceGoneError("img-x was deleted")),
  ).toEqual({
    error: { kind: "invalid-request", message: "img-x was deleted" },
    costUsd: 0,
    bug: false,
  });
});

test("any other throw before the provider call is a bug, never charged", () => {
  expect(failure({ at: "references" }, new Error("db down"))).toEqual({
    error: { kind: "internal", message: "db down" },
    costUsd: 0,
    bug: true,
  });
});

test("the run's own bound firing in the provider call is a retryable provider failure, cost unknown", () => {
  expect(
    failure({ at: "provider" }, new DOMException("aborted", "AbortError"), {
      timeout: fired(),
    }),
  ).toEqual({
    error: {
      kind: "provider-failed",
      message: "the provider did not answer within 110 s",
      retryable: true,
    },
    costUsd: null,
    bug: false,
  });
});

test("the server stopping mid-call is interrupted, cost unknown — even when the bound fired too", () => {
  expect(
    failure({ at: "provider" }, new Error("aborted"), {
      signal: fired(),
      timeout: fired(),
    }),
  ).toEqual({ error: { kind: "interrupted" }, costUsd: null, bug: false });
});

test("a provider throwing on its own breaks the contract: a bug, cost unknown", () => {
  expect(failure({ at: "provider" }, new Error("contract"))).toEqual({
    error: { kind: "internal", message: "contract" },
    costUsd: null,
    bug: true,
  });
});

test("a failure after the provider answered keeps what it charged", () => {
  expect(
    failure({ at: "stored", reportedCostUsd: 0.27 }, new Error("blob store")),
  ).toEqual({
    error: { kind: "internal", message: "blob store" },
    costUsd: 0.27,
    bug: true,
  });
  expect(
    failure({ at: "stored", reportedCostUsd: null }, new Error("x")).costUsd,
  ).toBeNull();
});
