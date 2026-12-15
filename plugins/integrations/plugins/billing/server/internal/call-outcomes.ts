import type { ServiceUnreachable } from "./service";

/**
 * Whether a call a service's client sent got to its host: `reached` (any
 * answer, a refusal or an error status included — the host answered) or
 * `unreachable` (the call threw {@link ServiceUnreachable}). A call that
 * failed any other way (a reset, a deadline, a bug) is neither: it says
 * nothing about the way there.
 */
export type ServiceCallOutcome =
  | { kind: "reached"; service: string; host: string; at: number }
  | { kind: "unreachable"; error: ServiceUnreachable };

type Listener = (outcome: ServiceCallOutcome) => void;

const listeners = new Set<Listener>();

/**
 * Be told how every call through every service client in this process ended
 * (`ServiceCallOutcome`) — the one place that sees whether the outside world
 * answers (infra/health/internet's machine state). Returns the unsubscribe.
 *
 * The listener runs synchronously inside the call, before its caller gets
 * the answer or the error: it only notes the outcome and starts its own
 * work (never awaits it); a throw fails the call that reported it.
 */
export function watchServiceCalls(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function emitServiceCall(outcome: ServiceCallOutcome): void {
  for (const listener of listeners) listener(outcome);
}
