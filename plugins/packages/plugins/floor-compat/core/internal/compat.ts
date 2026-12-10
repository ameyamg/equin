/**
 * Whether `new URL(raw, base)` parses — `URL.canParse`, spelled with the
 * constructor so it runs on every browser of the floor (`URL.canParse` is
 * Safari 17 / Chrome 120 / Firefox 115; equin.ai's home page crashed on it on
 * 2026-11-19). The constructor throws a `TypeError` on an invalid URL, and
 * only then.
 */
export function canParseUrl(raw: string | URL, base?: string | URL): boolean {
  try {
    new URL(raw, base);
    return true;
  } catch (err) {
    if (err instanceof TypeError) return false;
    throw err;
  }
}

/**
 * `new URL(raw, base)`, or null when it does not parse — `URL.parse` (Safari
 * 18 / Chrome 126 / Firefox 126), spelled for the floor.
 */
export function parseUrl(raw: string | URL, base?: string | URL): URL | null {
  return canParseUrl(raw, base) ? new URL(raw, base) : null;
}

/**
 * A JSON response — `Response.json(body, init)` (Safari 17), spelled for the
 * floor: the body serialized, `content-type: application/json;charset=utf-8`
 * (Bun's spelling, which the backends answered with until now) unless `init`
 * sets one. The in-browser server answers its requests through this on a
 * visitor's browser, so it must run on every floor browser.
 */
export function jsonResponse(body: unknown, init?: ResponseInit): Response {
  const headers = new Headers(init?.headers);
  if (!headers.has("content-type"))
    headers.set("content-type", "application/json;charset=utf-8");
  return new Response(JSON.stringify(body), { ...init, headers });
}

/** What `Promise.withResolvers` returns. */
export interface Resolvers<T> {
  promise: Promise<T>;
  resolve: (value: T | PromiseLike<T>) => void;
  reject: (reason?: unknown) => void;
}

/**
 * A promise and the functions that settle it — `Promise.withResolvers()`
 * (Safari 17.4 / Chrome 119 / Firefox 121), spelled for the floor.
 */
export function promiseWithResolvers<T>(): Resolvers<T> {
  let resolve!: Resolvers<T>["resolve"];
  let reject!: Resolvers<T>["reject"];
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/**
 * A signal that aborts as soon as any of `signals` does, with that signal's
 * reason — `AbortSignal.any(signals)` (Safari 17.4 / Chrome 116 / Firefox
 * 124), spelled for the floor. Already aborted: answers an aborted signal at
 * once. Its listeners are removed once it aborts — unlike the built-in,
 * which holds its sources weakly, a source that never aborts keeps one
 * listener (and the result) alive as long as it lives: join a long-lived
 * signal with a bounded one (a deadline), never with nothing that ends.
 */
export function anySignal(signals: Iterable<AbortSignal>): AbortSignal {
  const list = [...signals];
  const controller = new AbortController();
  const aborted = list.find((s) => s.aborted);
  if (aborted !== undefined) {
    controller.abort(aborted.reason);
    return controller.signal;
  }
  const onAbort = (event: Event): void => {
    for (const s of list) s.removeEventListener("abort", onAbort);
    controller.abort((event.target as AbortSignal).reason);
  };
  for (const s of list) s.addEventListener("abort", onAbort);
  return controller.signal;
}

/**
 * Bytes as base64, unfolded — `Uint8Array.prototype.toBase64()` (Safari 18.2 /
 * Chrome 140 / Firefox 133), spelled for the floor without `Buffer`, which no
 * browser host has. Built through `btoa` in slices, so a large image never
 * makes one giant argument list.
 */
export function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(binary);
}

/**
 * Base64 as bytes — `Uint8Array.fromBase64(text)`, spelled for the floor
 * without `Buffer`. Throws (`atob`'s `InvalidCharacterError`) on text that is
 * not base64, never a partial decode.
 */
export function base64ToBytes(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}
