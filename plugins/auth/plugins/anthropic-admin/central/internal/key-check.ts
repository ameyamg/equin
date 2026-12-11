import { z } from "zod";
import type { AuthIdentity } from "@plugins/auth/core";

/**
 * The key check: `GET /v1/organizations/me`, the Admin API's lightest read —
 * the organization the key belongs to
 * (https://platform.claude.com/docs/en/build-with-claude/administration-api).
 */
const OrganizationSchema = z.object({
  id: z.string(),
  type: z.literal("organization"),
  name: z.string(),
});

const ErrorSchema = z.object({
  error: z.object({ type: z.string(), message: z.string() }),
});

function errorText(body: unknown): string {
  const parsed = ErrorSchema.safeParse(body);
  return parsed.success
    ? `${parsed.data.error.type}: ${parsed.data.error.message}`
    : "no reason given";
}

/**
 * Reads the key check's answer: the identity to store, or a throw in words
 * the setup shows. 401 is a key Anthropic does not know; 403 a key that is
 * not an Admin key (an ordinary API key reaches no `/v1/organizations` read).
 */
export function readAdminKeyCheck(status: number, raw: string): AuthIdentity {
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new Error(
      `Anthropic's key check answered HTTP ${status}, not JSON: ${raw.slice(0, 300)}`,
    );
  }
  if (status === 401)
    throw new Error(
      `Anthropic refused this key (${errorText(body)}). Copy it again from the Console → Settings → Admin keys.`,
    );
  if (status === 403)
    throw new Error(
      `This key may not read the organization (${errorText(body)}): it must be an Admin key (sk-ant-admin…), made in the Console → Settings → Admin keys by an organization admin.`,
    );
  if (status < 200 || status >= 300)
    throw new Error(
      `Anthropic's key check failed (HTTP ${status}): ${errorText(body)}`,
    );
  const parsed = OrganizationSchema.safeParse(body);
  if (!parsed.success)
    throw new Error(
      `Anthropic's key check answered an unknown shape (HTTP ${status}): ${raw.slice(0, 300)}`,
    );
  return {
    accountId: "primary",
    displayName: `Anthropic · ${parsed.data.name}`,
  };
}
