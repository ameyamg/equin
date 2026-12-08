import { INSPECT_EXIT_TRAILER } from "./constants";

/**
 * What one inspect session sends as its remote command:
 * `v1 <conversation-id> <base64 of the command's UTF-8>`.
 *
 * The forced command never hands the string to a shell to parse: it reads
 * `$SSH_ORIGINAL_COMMAND`, so no quoting of the user's command can break out,
 * and the conversation id lands in the audit entry. `-` when the caller is no
 * agent session. A raw `ssh` with the key (no `v1`) still runs, logged as
 * unattributed.
 */
export function encodeInspectRequest(opts: {
  conversationId: string | undefined;
  command: string;
}): string {
  const conv = opts.conversationId ?? "-";
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(conv)) {
    throw new Error(
      `encodeInspectRequest: conversation id ${JSON.stringify(conv)} is not [A-Za-z0-9_-]{1,80}`,
    );
  }
  if (opts.command.trim() === "") {
    throw new Error("encodeInspectRequest: empty command");
  }
  return `v1 ${conv} ${base64OfUtf8(opts.command)}`;
}

function base64OfUtf8(text: string): string {
  let binary = "";
  for (const byte of new TextEncoder().encode(text)) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

/** What the box verifies a window by: the signed statement and the passkey's assertion of it. */
export interface WindowAuth {
  statement: string;
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

/**
 * What one tier-2 / tier-3 session sends as its remote command:
 * `w1 <conversation-id> <grant id> <base64 command> <base64 auth JSON>`.
 * The auth rides on every command: the box re-verifies the signature each
 * time, so its own record of the window is never the only thing trusted.
 */
export function encodeWindowRequest(opts: {
  conversationId: string;
  grantId: string;
  command: string;
  auth: WindowAuth;
}): string {
  if (!/^[A-Za-z0-9_-]{1,80}$/.test(opts.conversationId))
    throw new Error(
      `encodeWindowRequest: conversation id ${JSON.stringify(opts.conversationId)} is not [A-Za-z0-9_-]{1,80}`,
    );
  if (!/^pgr-[A-Za-z0-9-]{1,80}$/.test(opts.grantId))
    throw new Error(
      `encodeWindowRequest: grant id ${JSON.stringify(opts.grantId)}`,
    );
  if (opts.command.trim() === "")
    throw new Error("encodeWindowRequest: empty command");
  return `w1 ${opts.conversationId} ${opts.grantId} ${base64OfUtf8(opts.command)} ${base64OfUtf8(JSON.stringify(opts.auth))}`;
}

/** What main sends the box when a window closes early (unsigned: closing only removes power). */
export function encodeWindowClose(grantId: string): string {
  if (!/^pgr-[A-Za-z0-9-]{1,80}$/.test(grantId))
    throw new Error(`encodeWindowClose: grant id ${JSON.stringify(grantId)}`);
  return `close ${grantId}`;
}

/**
 * What main sends a box to apply an approver change it applied:
 * `approvers <base64 auth JSON>`, through the tier-3 key (window-shell routes
 * it to the gate, which verifies the signature and applies it once).
 */
export function encodeApproversChange(auth: WindowAuth): string {
  return `approvers ${base64OfUtf8(JSON.stringify(auth))}`;
}

/**
 * Splits `inspect-shell`'s stderr into what the command wrote and its exit
 * code (the trailer line). `null` exit: no trailer, so the forced command did
 * not run the command to the end (an older box, a refusal before it ran) and
 * the caller reports the session's own failure.
 */
export function splitInspectStderr(
  stderr: string,
  trailer: string = INSPECT_EXIT_TRAILER,
): {
  stderr: string;
  exitCode: number | null;
} {
  const lines = stderr.split("\n");
  // The trailer is the last non-empty line.
  let i = lines.length - 1;
  while (i >= 0 && lines[i] === "") i--;
  const last = i >= 0 ? lines[i]! : "";
  if (!last.startsWith(trailer)) return { stderr, exitCode: null };
  const code = Number(last.slice(trailer.length));
  if (!Number.isInteger(code)) return { stderr, exitCode: null };
  // inspect-shell writes a newline before the trailer, so drop it too.
  let end = i;
  if (end > 0 && lines[end - 1] === "") end--;
  return { stderr: lines.slice(0, end).join("\n"), exitCode: code };
}
