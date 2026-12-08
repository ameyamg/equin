/**
 * A deploy secret's key: the name of its credential on the box (the
 * `<KEY>.cred` file, the systemd credential id), spelled like an env-var name
 * so it is safe as a file name, a unit-file word and a URL query value as is.
 */
export const DEPLOY_SECRET_KEY_PATTERN = /^[A-Z][A-Z0-9_]*$/;

/**
 * One secret a deployed composition needs on its box. Plain data: the plugin
 * that needs it exports it from its `core/`, and the deploy side discovers
 * every declaration in a composition's closure — never by name.
 */
export interface DeploySecret {
  readonly kind: "deploy-secret";
  /** The credential it is delivered as on the box (`RESEND_API_KEY`). */
  readonly key: string;
  /** What it is for, in one sentence — shown on the approval card. */
  readonly description: string;
  /**
   * Whether the box runs without it. A required secret (the default) holds
   * every deploy until it has a value; an optional one with no value reads
   * `not-set` and ships nothing — the box reads it `unset` — while a value,
   * once entered, is approved like any other (nothing reaches a box unseen).
   */
  readonly optional: boolean;
  /**
   * Who reads it on the box. `app` (the default): the deployed composition,
   * as an encrypted systemd credential of its unit — declared in a plugin of
   * its closure. `box`: converge itself, to configure the machine (an Ubuntu
   * Pro token). Never installed as a credential, so neither the app nor an
   * agent acting as its run user can read it; and required of EVERY
   * deployment whatever its closure, since every deployment is converged.
   */
  readonly target: DeploySecretTarget;
}

/** Who reads a deploy secret on the box: see {@link DeploySecret.target}. */
export type DeploySecretTarget = "app" | "box";

export function defineDeploySecret(spec: {
  key: string;
  description: string;
  /** A static `true` literal or absent — the deploy side reads it from source (`plugin-meta/facets/deploy-secrets`). */
  optional?: true;
  /** A static `"box"` literal or absent (`app`) — read from source like `optional`. */
  for?: "box";
}): DeploySecret {
  if (!DEPLOY_SECRET_KEY_PATTERN.test(spec.key)) {
    throw new Error(
      `defineDeploySecret: key ${JSON.stringify(spec.key)} is not an env-var name (${DEPLOY_SECRET_KEY_PATTERN})`,
    );
  }
  return {
    kind: "deploy-secret",
    key: spec.key,
    description: spec.description,
    optional: spec.optional === true,
    target: spec.for ?? "app",
  };
}
