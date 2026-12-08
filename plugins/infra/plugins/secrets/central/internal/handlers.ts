import { HttpError, implement } from "@plugins/infra/plugins/endpoints/core";
import {
  isNamespace,
  MAIN_WORKTREE_NAME,
} from "@plugins/infra/plugins/namespace/core";
import {
  secretsGet,
  secretsSet,
  secretsDelete,
  secretsHas,
  secretsMeta,
  secretsList,
  secretsAgentOpen,
  secretsAgentClose,
  isSealedSecretNamespace,
  SECRETS_CALLER_HEADER,
  type SecretScope,
  type SecretWorktreeAccess,
} from "@plugins/infra/plugins/secrets/core";
import {
  InstanceWriteRefusedError,
  SealedReadRefusedError,
  WorktreeRefusedError,
} from "./layers";
import { AgentRunNotYoursError } from "./agent-runs";
import { agentRuns } from "./agent-runs-default";
import {
  resolveScope,
  resolveWorktreeAccess,
  ScopeMismatchError,
  WorktreeAccessMismatchError,
} from "./legacy-scope";
import {
  deleteLocal,
  getLocal,
  getMetadataLocal,
  getSealedLocal,
  hasLocal,
  listKeysLocal,
  setLocal,
  type Access,
} from "./store";

/**
 * Who asks, about which kind of namespace: the scope and worktree access the
 * namespace was declared with (the body), and the caller's own namespace claim
 * (the header — absent for a process that declared none). Only main's exact
 * name is main: a missing claim is not. A header that is not a namespace is a
 * 400, not an anonymous caller.
 */
function accessOf(
  req: Request,
  body: {
    namespace: string;
    scope?: SecretScope;
    worktrees?: SecretWorktreeAccess;
  },
): Access {
  const caller = req.headers.get(SECRETS_CALLER_HEADER);
  if (caller !== null && !isNamespace(caller)) {
    throw new HttpError(
      400,
      `${SECRETS_CALLER_HEADER} "${caller}" is not a namespace.`,
    );
  }
  try {
    return {
      scope: resolveScope(body.namespace, body.scope),
      caller,
      main: caller === MAIN_WORKTREE_NAME,
      worktrees: resolveWorktreeAccess(body.namespace, body.worktrees),
    };
  } catch (err) {
    if (
      err instanceof ScopeMismatchError ||
      err instanceof WorktreeAccessMismatchError
    )
      throw new HttpError(400, err.message);
    throw err;
  }
}

/** A refused read or write is the caller's error, loud: 403 with the reason. */
async function refusable<T>(op: () => T | Promise<T>): Promise<T> {
  try {
    return await op();
  } catch (err) {
    if (
      err instanceof InstanceWriteRefusedError ||
      err instanceof WorktreeRefusedError ||
      err instanceof SealedReadRefusedError ||
      err instanceof AgentRunNotYoursError
    ) {
      throw new HttpError(403, err.message);
    }
    throw err;
  }
}

export const handleGet = implement(secretsGet, async ({ body, req }) => {
  const value = await refusable(() =>
    getLocal(accessOf(req, body), body.namespace, body.key),
  );
  return { value: value ?? null };
});

export const handleSet = implement(secretsSet, async ({ body, req }) => {
  await refusable(() =>
    setLocal(accessOf(req, body), body.namespace, body.key, body.value),
  );
});

export const handleDelete = implement(secretsDelete, async ({ body, req }) => {
  await refusable(() =>
    deleteLocal(accessOf(req, body), body.namespace, body.key),
  );
});

export const handleHas = implement(secretsHas, async ({ body, req }) => {
  return { has: hasLocal(accessOf(req, body), body.namespace, body.key) };
});

export const handleMeta = implement(secretsMeta, async ({ body, req }) => {
  return getMetadataLocal(accessOf(req, body), body.namespace, body.key);
});

export const handleList = implement(secretsList, async ({ body, req }) => {
  return { keys: listKeysLocal(accessOf(req, body), body.namespace) };
});

/**
 * Open an ssh-agent run for a sealed key (`agent-runs.ts`). Who may: main for
 * main's value, any other caller for its own overlay's only — judged by
 * `getSealedLocal`, which refuses main's layer to a non-main caller whatever
 * the request declared. The namespace must be sealed in central's own record.
 */
export const handleAgentOpen = implement(
  secretsAgentOpen,
  async ({ body, req }) => {
    if (!isSealedSecretNamespace(body.namespace)) {
      throw new HttpError(
        400,
        `Secrets: "${body.namespace}" is not a sealed namespace — read it with getSecret.`,
      );
    }
    const access = accessOf(req, body);
    const privateKey = await refusable(() =>
      getSealedLocal(access, body.namespace, body.key),
    );
    if (privateKey === undefined) return { kind: "unset" as const };
    const run = await agentRuns.open({
      caller: access.caller,
      namespace: body.namespace,
      key: body.key,
      purpose: body.purpose,
      ttlMs: body.ttlMs,
      privateKey,
    });
    return { kind: "open" as const, ...run };
  },
);

export const handleAgentClose = implement(
  secretsAgentClose,
  async ({ body, req }) => {
    const caller = req.headers.get(SECRETS_CALLER_HEADER);
    if (caller !== null && !isNamespace(caller)) {
      throw new HttpError(
        400,
        `${SECRETS_CALLER_HEADER} "${caller}" is not a namespace.`,
      );
    }
    const outcome = await refusable(() => agentRuns.close(caller, body.runId));
    return { outcome };
  },
);
