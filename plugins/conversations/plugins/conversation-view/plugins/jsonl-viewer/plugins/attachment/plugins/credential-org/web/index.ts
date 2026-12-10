import type { PluginDefinition } from "@plugins/framework/plugins/web-sdk/core";
import { attachmentRenderer } from "@plugins/conversations/plugins/conversation-view/plugins/jsonl-viewer/plugins/attachment/web";
import { CredentialOrgView } from "./components/credential-org-view";

export default {
  description:
    "Renders the credential_org attachment — which organization the session's credential belongs to — as one quiet line in the session context, naming the organization by the start of its uuid.",
  contributions: [
    ...attachmentRenderer({
      match: "credential_org",
      component: CredentialOrgView,
      role: "context",
    }),
  ],
} satisfies PluginDefinition;
