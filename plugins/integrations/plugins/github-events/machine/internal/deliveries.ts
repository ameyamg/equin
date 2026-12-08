import { releasesWatched, watchFor } from "../../server";
import {
  DELIVERY_EVENTS,
  DeliverySchemas,
  failedJobOf,
  jobRunKey,
  releaseFacts,
  type DeliveryEvent,
} from "./events";
import {
  forwarderHooks,
  markConnected,
  markDelivered,
  markHook,
  repoSigning,
} from "./forwarders";
import { addFailedJob, deleteRelease, upsertRelease } from "./ingest";
import { followJobRun, ingestRun } from "./job-run";
import { catchUps, runningGh } from "./lifecycle";
import { githubEventsLog } from "./log";
import { unsignedDelivery } from "./refusal";

function isDeliveryEvent(name: string | null): name is DeliveryEvent {
  return name !== null && (DELIVERY_EVENTS as string[]).includes(name);
}

/**
 * `POST /api/github-events/deliveries` — one GitHub delivery, posted by a
 * forwarder. The signature is checked over the raw bytes before anything is
 * parsed: a body no current forwarder signed is refused (401) and never
 * read; the refusal names the hook that sent it (`./refusal`). An event of
 * a workflow or release nobody watches is dropped.
 */
export async function handleDelivery(req: Request): Promise<Response> {
  const body = new Uint8Array(await req.arrayBuffer());
  const repo = repoSigning(body, req.headers.get("x-hub-signature-256"));
  if (repo === null) {
    const refusal = unsignedDelivery(req.headers, forwarderHooks());
    githubEventsLog.publish(refusal.detail);
    return new Response(refusal.body, { status: 401 });
  }
  markHook(repo, req.headers.get("x-github-hook-id"));
  const event = req.headers.get("x-github-event");
  if (!isDeliveryEvent(event))
    return new Response(`event ${event ?? "(none)"} is not forwarded\n`, {
      status: 400,
    });
  // Any delivery its current forwarder signed proves it connected — the ping
  // that says so can be lost (`pingForwarderHook`). Owes the catch-up a ping
  // would have started.
  if (event !== "ping" && markDelivered(repo)) catchUps.owe(repo);
  const json: unknown = JSON.parse(new TextDecoder().decode(body));
  await ingest(repo, event, json);
  return new Response(null, { status: 204 });
}

async function ingest(
  signer: string,
  event: DeliveryEvent,
  json: unknown,
): Promise<void> {
  switch (event) {
    case "ping": {
      const d = DeliverySchemas.ping.parse(json);
      assertSameRepo(signer, d.repository.full_name);
      markConnected(signer);
      // Off the delivery's path: the forwarder waits on this answer. Owed
      // until one succeeds (`./owed-work`).
      catchUps.owe(signer);
      return;
    }
    case "workflow_run": {
      const run = DeliverySchemas.workflow_run.parse(json).workflow_run;
      assertSameRepo(signer, run.repository.full_name);
      const watch = watchFor(signer, run.path);
      if (watch === null) return;
      await ingestRun(runningGh(), watch, run);
      return;
    }
    case "workflow_job": {
      const d = DeliverySchemas.workflow_job.parse(json);
      assertSameRepo(signer, d.repository.full_name);
      // The run first: a failed job then lands on a stored row.
      await followJobRun(runningGh(), signer, d.workflow_job);
      const failed = failedJobOf(d.workflow_job);
      if (failed === null) return;
      await addFailedJob(jobRunKey(signer, d.workflow_job), failed);
      return;
    }
    case "release": {
      const d = DeliverySchemas.release.parse(json);
      assertSameRepo(signer, d.repository.full_name);
      if (!releasesWatched(signer)) return;
      const facts = releaseFacts(signer, d.release);
      if (d.action === "deleted") await deleteRelease(facts.id);
      else await upsertRelease(facts);
      return;
    }
  }
}

/** A forwarder only forwards its own repo's events: anything else is a bug, loudly. */
function assertSameRepo(signer: string, repo: string): void {
  if (repo !== signer)
    throw new Error(
      `[github-events] the ${signer} forwarder delivered an event of ${repo}`,
    );
}
