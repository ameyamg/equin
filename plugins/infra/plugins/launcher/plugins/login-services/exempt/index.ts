import type { Exemptions } from "@plugins/framework/plugins/tooling/plugins/exempt/core";

export default [
  {
    rule: "user-path/no-unproven-claim",
    paths: ["machine/internal/launchd.ts", "machine/internal/systemd.ts"],
    kind: "sanctioned",
    reason:
      "The service definition the app installs at the OS's fixed per-user location (~/Library/LaunchAgents/<label>.plist, the user systemd unit dir).",
  },
  {
    rule: "billing:no-undeclared-host",
    paths: [
      "machine/internal/launchd-plist.ts",
      "machine/internal/macos-app-plist.ts",
    ],
    kind: "sanctioned",
    reason:
      "Apple's plist DOCTYPE (www.apple.com/DTDs/PropertyList-1.0.dtd): an XML document type identifier, never fetched.",
  },
] satisfies Exemptions;
