import { HttpError } from "@plugins/infra/plugins/endpoints/server";
import { implementMachine } from "@plugins/infra/plugins/endpoints/machine";
import { installDepEndpoint, removeDepEndpoint } from "../../core";
import {
  declaredDep,
  markDepKept,
  removeDep,
  unmarkDepKept,
  UnknownDepError,
} from "../../deps";
import { requestDep } from "../../server";

async function lookup(id: string) {
  try {
    return await declaredDep(id);
  } catch (err) {
    if (err instanceof UnknownDepError) throw new HttpError(404, err.message);
    throw err;
  }
}

export const handleInstallDep = implementMachine(
  installDepEndpoint,
  async ({ body }) => {
    const dep = await lookup(body.id);
    // A person asked for it: keep it installed across identity moves (the
    // deps.keep-current warm-up installs each new one on main's boot).
    await markDepKept(dep);
    await requestDep(dep);
    return { id: dep.id };
  },
);

export const handleRemoveDep = implementMachine(
  removeDepEndpoint,
  async ({ body }) => {
    const dep = await lookup(body.id);
    const outcome = await removeDep(dep);
    if (outcome.kind === "busy") {
      throw new HttpError(
        409,
        `${body.id} is being installed (or swept) right now; remove it once that finishes.`,
      );
    }
    if (outcome.kind === "held") {
      throw new HttpError(
        409,
        `${body.id} is in use by ${outcome.holders.join(", ")} (a running process reads it); remove it once that stops.`,
      );
    }
    // Removed (or nothing to remove): the person no longer wants it kept.
    await unmarkDepKept(dep);
    return outcome;
  },
);
