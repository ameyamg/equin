/**
 * A job's `when` decides at delivery whether an event reaches it at all: an
 * event it declines resolves to no delivery, so no queue row and no run.
 */
import { describe, expect, test } from "bun:test";
import { z } from "zod";
import {
  defineJob,
  type JobCtx,
  UNSAFE_getRegisteredJob,
} from "@plugins/infra/plugins/jobs/server";
import { resolveDelivery } from "./deliver";

const doneOnly = defineJob({
  name: "events-test.deliver-when-done",
  description: "Test job that reacts to done statuses only.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z.object({ status: z.string() }).passthrough(),
  when: (event) => event.status === "done",
  run: ({ event }) => {
    if (event !== undefined) ran.push(event.status);
  },
});
await doneOnly.register();
const ran: string[] = [];

const throwing = defineJob({
  name: "events-test.deliver-when-throws",
  description: "Test job whose event filter throws.",
  hold: "instant",
  input: z.object({}),
  dedup: "none",
  event: z.object({ status: z.string() }).passthrough(),
  when: () => {
    throw new Error("broken filter");
  },
  run: () => {},
});
await throwing.register();

const delivery = (status: string, jobName: string = doneOnly.name) => ({
  eventName: "events-test.status",
  triggerId: "00000000-0000-4000-8000-000000000001",
  jobName,
  jobWith: {},
  eventPayload: { status },
  oneShot: false,
});

describe("resolveDelivery with a job's when", () => {
  test("an event the job accepts is delivered, with its event", async () => {
    const resolved = await resolveDelivery(delivery("done"));
    expect(resolved?.event).toEqual({ status: "done" });
  });

  test("an event the job declines is not delivered", async () => {
    expect(await resolveDelivery(delivery("working"))).toBeNull();
  });

  test("a when that throws is skipped, never thrown into the emitter", async () => {
    expect(await resolveDelivery(delivery("done", throwing.name))).toBeNull();
  });

  test("a row queued before its job had a when still runs only what when takes", async () => {
    const job = UNSAFE_getRegisteredJob(doneOnly.name);
    const ctx = {} as JobCtx;
    await job?.run({ input: {}, event: { status: "working" }, ctx });
    await job?.run({ input: {}, event: { status: "done" }, ctx });
    expect(ran).toEqual(["done"]);
  });
});
