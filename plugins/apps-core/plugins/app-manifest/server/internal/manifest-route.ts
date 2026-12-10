import { knownApp } from "@plugins/apps-core/server";
import { HttpError, implement } from "@plugins/infra/plugins/endpoints/server";
import { getAppManifest, installableApp } from "../../core";
import { appManifestFor } from "./manifest";

/** `GET /api/apps/:appId/manifest.webmanifest` — 404 for an app that cannot be installed. */
export const handleAppManifest = implement(
  getAppManifest,
  async ({ params }) => {
    const app = installableApp(await knownAppList(params.appId), params.appId);
    if (app === undefined) {
      throw new HttpError(
        404,
        `No installable app "${params.appId}" (unknown, or unlisted).`,
      );
    }
    return appManifestFor(app);
  },
);

/** The app of `appId` as a list (what `installableApp` looks in). */
async function knownAppList(appId: string) {
  const found = await knownApp(appId);
  return found === undefined ? [] : [found];
}
