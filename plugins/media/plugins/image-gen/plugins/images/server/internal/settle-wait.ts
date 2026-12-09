import {
  DatabaseDriver,
  db,
  type ListenSession,
} from "@plugins/database/server";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import {
  IMAGE_REQUEST_SETTLED_CHANNEL,
  requestById,
  type RequestRow,
} from "./store";

/** Thrown when a request a caller waits on did not settle within its bound. */
export class RequestNotSettledError extends Error {
  constructor(requestId: string, boundMs: number) {
    super(
      `image request ${requestId} did not settle within ${Math.round(boundMs / 60_000)} min — its expiry should have failed it; is the job queue running?`,
    );
    this.name = "RequestNotSettledError";
  }
}

/**
 * Waits until request `requestId` is settled (`done` or `failed`) and answers
 * its row — on its settle's NOTIFY (`IMAGE_REQUEST_SETTLED_CHANNEL`), never a
 * poll. The row is read once the LISTEN is active, and again on every wake,
 * so a settle committed before the LISTEN is seen by the read. A lost
 * session is opened again, then the row re-read (a NOTIFY may have been
 * missed). Bounded by `boundMs` of awake time: the request's own expiry
 * settles it before then, so passing it means the queue is not running.
 */
export async function awaitRequestSettled(
  requestId: string,
  boundMs: number,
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
  const deadline = awakeTimeoutSignal(boundMs);
  const onDeadline = () => wake?.();
  deadline.addEventListener("abort", onDeadline);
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
      if (row.state === "done" || row.state === "failed") return row;
      if (deadline.aborted)
        throw new RequestNotSettledError(requestId, boundMs);
      if (!notified) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
        wake = null;
      }
    }
  } finally {
    deadline.removeEventListener("abort", onDeadline);
    await session.close();
  }
}
