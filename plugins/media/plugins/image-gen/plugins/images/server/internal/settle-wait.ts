import {
  DatabaseDriver,
  db,
  type ListenSession,
} from "@plugins/database/server";
import {
  IMAGE_REQUEST_SETTLED_CHANNEL,
  requestById,
  type RequestRow,
} from "./store";

/**
 * Waits until request `requestId` is settled (`done` or `failed`) or `until`
 * aborts, and answers its row as it then stands — settled, or not yet (the
 * caller reads `state`). Woken by its settle's NOTIFY
 * (`IMAGE_REQUEST_SETTLED_CHANNEL`), never a poll. The row is read once the
 * LISTEN is active, and again on every wake, so a settle committed before the
 * LISTEN is seen by the read. A lost session is opened again, then the row
 * re-read (a NOTIFY may have been missed). `until` may already be aborted:
 * then the row is read once and answered.
 */
export async function awaitRequestSettled(
  requestId: string,
  until: AbortSignal,
): Promise<RequestRow> {
  let notified = false;
  let lost = false;
  let wake: (() => void) | null = null;
  const ring = () => {
    notified = true;
    wake?.();
  };
  const open = () =>
    DatabaseDriver.get().listen(
      "image-gen-settled",
      [IMAGE_REQUEST_SETTLED_CHANNEL],
      {
        notification: (_channel, payload) => {
          if (payload === requestId) ring();
        },
        lost: () => {
          lost = true;
          ring();
        },
      },
    );
  let session: ListenSession = await open();
  const onAbort = () => wake?.();
  until.addEventListener("abort", onAbort);
  try {
    for (;;) {
      if (lost) {
        lost = false;
        session = await open();
      }
      notified = false;
      const row = await requestById(db, requestId);
      if (row === null) {
        throw new Error(`image request ${requestId} was deleted while it ran`);
      }
      if (row.state === "done" || row.state === "failed" || until.aborted)
        return row;
      if (!notified) {
        await new Promise<void>((resolve) => {
          wake = resolve;
          // An abort between the check above and here rang no one.
          if (until.aborted) resolve();
        });
        wake = null;
      }
    }
  } finally {
    until.removeEventListener("abort", onAbort);
    await session.close();
  }
}

/** A request's row as it stands now, or `null` when there is none. */
export function readImageRequest(
  requestId: string,
): Promise<RequestRow | null> {
  return requestById(db, requestId);
}

/**
 * A request still unsettled past its own expiry (and a grace for the expiry
 * job's pickup): the job queue settles every request by then, so a waiter
 * that sees this one is told the queue is not running, never left waiting.
 */
export class RequestNotSettledError extends Error {
  constructor(requestId: string, state: string) {
    super(
      `image request ${requestId} is still ${state} past its expiry — its expiry job should have failed it; is the job queue running?`,
    );
    this.name = "RequestNotSettledError";
  }
}
