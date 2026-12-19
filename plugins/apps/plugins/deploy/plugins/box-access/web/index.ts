import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { ServerDetail } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  EnrolledAccessActions,
  EnrolledAccessSection,
} from "./components/enrolled-access-section";

export default {
  description:
    "A server enrolled for box access (`./equin box enroll`) gets a Box access section on its page in place of the SSH key panel (which is not offered for it): that it holds no deploy key by design, how agents reach it (read-only as equin-inspect, root only inside a window approved with Touch ID) and the command to re-enroll it.",
  contributions: [
    ServerDetail.Section({
      id: "box-access",
      label: "Box access",
      column: "side",
      icon: symbol("shield"),
      actions: EnrolledAccessActions,
      useAvailable: ({ server }) => server.boxEnrolledAt !== null,
      useDefaultOpen: () => true,
      component: EnrolledAccessSection,
    }),
  ],
} satisfies PluginDefinition;
