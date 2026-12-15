import type { StopActivation } from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import {
  activationHref,
  runActivation,
  type Activation,
  type Gesture,
  type LinkTarget,
} from "@plugins/primitives/plugins/link-gesture/core";

/**
 * The sealed activations, each to the `Activation` it carries. A WeakMap, so
 * the seal is an object with nothing on it to read: the only way back to the
 * `Activation` is this module, which the plugin's barrel does not export.
 */
const sealed = new WeakMap<StopActivation, Activation>();

/**
 * Seal an activation for a focus stop (see `StopActivation`): a host hands
 * its items this, so an item draws its activation only through a stop hook.
 */
export function stopActivation(activation: Activation): StopActivation {
  const seal = Object.freeze({}) as StopActivation;
  sealed.set(seal, activation);
  return seal;
}

/** The `Activation` an activation given to a stop carries — sealed or not. */
export function openActivation(
  activation: Activation | StopActivation,
): Activation {
  if (typeof activation === "function") return activation;
  const inner = sealed.get(activation as StopActivation);
  if (inner !== undefined) return inner;
  // An unsealed `LinkTarget` is its own activation; anything else is a seal
  // this module never made (a second copy of the module, a hand-made `{}`).
  if (isLinkTarget(activation)) return activation;
  throw new Error(
    "focus-group: an activation that is neither an Activation nor a seal made by this module's stopActivation()",
  );
}

function isLinkTarget(value: object): value is LinkTarget {
  return (
    "open" in value &&
    typeof value.open === "function" &&
    "href" in value &&
    typeof value.href === "function"
  );
}

/**
 * Run a stop's activation from a path that draws no element — a step key
 * moving the selection, a map pin, a tree row's select — with that input's
 * gesture (`PLAIN_GESTURE` when there is none to read).
 */
export function runStopActivation(
  activation: Activation | StopActivation,
  gesture: Gesture,
): void {
  runActivation(openActivation(activation), gesture);
}

/** The URL an "elsewhere" gesture on the stop opens, or `undefined` for a
 *  plain action (and for no activation). */
export function stopActivationHref(
  activation: Activation | StopActivation | undefined,
): (() => string) | undefined {
  return activation === undefined
    ? undefined
    : activationHref(openActivation(activation));
}
