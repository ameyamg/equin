import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "billing:no-undeclared-host",
    paths: ["central/internal/descriptor.ts"],
    kind: "sanctioned",
    reason:
      "Names the OAuth scope https://mail.google.com/ (Gmail's full-access scope): a scope identifier, never fetched. The hosts this file does fetch (accounts.google.com, oauth2 / openidconnect.googleapis.com) are declared by this plugin's google-apis service.",
  },
] satisfies Exemptions;
