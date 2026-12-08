import { releasesWatched, watchFor, type GitHubWatch } from "../../server";
import { failedJobsLoader, refreshReleases } from "./catch-up";
import {
  JobListSchema,
  runEndedByJobs,
  RunSchema,
  runFacts,
  type GitHubJobPayload,
  type GitHubRunPayload,
} from "./events";
import { readRunAttempt, unreadableRunReader } from "./attempt-read";
import { ghApi, ghApiFound } from "./gh";
import { catchUps } from "./lifecycle";
import { githubEventsLog } from "./log";
import { reportIfFailed, upsertRun } from "./ingest";

/**
 * Store a watched run as GitHub states it, and act on its end: file its
 * failure (once per attempt), and re-read the repo's releases when they are
 * watched — the run that publishes or uploads to a release ending is when its
 * assets are known (an asset upload sends no `release` event).
 */
export async function ingestRun(
  gh: string,
  watch: GitHubWatch,
  run: GitHubRunPayload,
): Promise<void> {
  const stored = await upsertRun(
    runFacts(run, { headIsRunName: watch.headIsRunName === true }),
  );
  if (stored.status !== "completed") return;
  await reportIfFailed(stored, failedJobsLoader(gh));
  if (releasesWatched(watch.repo)) await refreshReleases(gh, watch.repo);
}

/**
 * A `workflow_job` delivery, followed to its run: read the run attempt it
 * belongs to and ingest it as a `workflow_run` delivery would be.
 *
 * Why the job and not the run's own event: GitHub's forwarder hooks (the
 * `cli` hook `gh webhook forward` creates) are delivered `workflow_job`
 * events but no `workflow_run` and no `release` one, though subscribed to
 * all three — the 2026-12-02 release's run sent 11 job deliveries and
 * nothing else, so the releases row waited until main's next restart's
 * catch-up. A job's delivery names its run; the run's state is one REST read.
 *
 * The attempt of a run GitHub just created may not be served yet
 * (`readRunAttempt`); then the run is read later (`unreadableRunReader`).
 *
 * A completed job whose run still reads in progress may be the last one: the
 * attempt's jobs are read, and when every one has completed the run is
 * ingested as ended (`runEndedByJobs`).
 */
export async function followJobRun(
  gh: string,
  repo: string,
  job: GitHubJobPayload,
): Promise<void> {
  const attempt = `repos/${repo}/actions/runs/${job.run_id}/attempts/${job.run_attempt}`;
  const read = await readRunAttempt(
    () => ghApiFound(gh, attempt, RunSchema.nullable()),
    (ms) => Bun.sleep(ms),
  );
  if (read.kind === "not-readable-yet") {
    const reader = unreadableRunReader(job);
    githubEventsLog.publish(
      `run ${repo}#${job.run_id} attempt ${job.run_attempt} not served by GitHub after ${read.tries} reads (job ${job.id} ${job.status}); ${reader === "catch-up" ? "owing a catch-up of the repo" : "its next job delivery reads it"}`,
    );
    if (reader === "catch-up") catchUps.owe(repo);
    return;
  }
  const { run } = read;
  const watch = watchFor(repo, run.path);
  if (watch === null) return;
  if (run.status === "completed" || job.status !== "completed")
    return ingestRun(gh, watch, run);
  const { jobs } = await ghApi(
    gh,
    `${attempt}/jobs?per_page=100`,
    JobListSchema,
  );
  await ingestRun(gh, watch, runEndedByJobs(run, jobs) ?? run);
}
