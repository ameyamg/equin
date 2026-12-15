import {
  useMirrorCopy,
  type MirrorCopy,
} from "@plugins/apps/plugins/deploy/plugins/site-mirror/plugins/pull/web";
import { SITE_SUBSCRIBERS_MIRROR_SET_ID } from "@plugins/apps/plugins/deploy/plugins/site-subscribers/plugins/intake/core";

/** Where this computer's copy of a deployment's subscribers stands (site-mirror's `useMirrorCopy`). */
export type SubscribersCopy = MirrorCopy;

export function useSubscribersCopy(deploymentId: string): SubscribersCopy {
  return useMirrorCopy(deploymentId, SITE_SUBSCRIBERS_MIRROR_SET_ID);
}
