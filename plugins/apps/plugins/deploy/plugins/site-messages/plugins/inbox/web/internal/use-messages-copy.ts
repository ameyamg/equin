import {
  useMirrorCopy,
  type MirrorCopy,
} from "@plugins/apps/plugins/deploy/plugins/site-mirror/plugins/pull/web";
import { SITE_MESSAGES_MIRROR_SET_ID } from "@plugins/apps/plugins/deploy/plugins/site-messages/plugins/intake/core";

/** Where this computer's copy of a deployment's messages stands (site-mirror's `useMirrorCopy`). */
export type MessagesCopy = MirrorCopy;

export function useMessagesCopy(deploymentId: string | null): MessagesCopy {
  return useMirrorCopy(deploymentId, SITE_MESSAGES_MIRROR_SET_ID);
}
