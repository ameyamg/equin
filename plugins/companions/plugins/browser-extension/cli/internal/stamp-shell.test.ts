import { describe, expect, test } from "bun:test";
import {
  EXTENSION_BUILD_PLACEHOLDER,
  SHELL_DIGEST_PLACEHOLDER,
  stampShell,
} from "./stamp-shell";

const P = EXTENSION_BUILD_PLACEHOLDER;
const D = SHELL_DIGEST_PLACEHOLDER;

function shell(over: Record<string, string> = {}): Map<string, Buffer> {
  const files: Record<string, string> = {
    "manifest.json": JSON.stringify({ name: "equin", version_name: P }),
    "popup.js": `const b="${P}",d="${D}";`,
    "popup.html": `<script src="popup.js"></script>`,
    "background.js": `const b="${P}";`,
    "offscreen.js": `const b="${P}";`,
    "content.js": `(()=>{const b="${P}"})();`,
    "icon-16.png": "\u0089PNG",
    ...over,
  };
  return new Map(
    Object.entries(files).map(([name, text]) => [name, Buffer.from(text)]),
  );
}

describe("stampShell", () => {
  test("the manifest and every script carry the same extension build", () => {
    const { digest, extensionBuild, files } = stampShell(shell());
    const manifest = JSON.parse(String(files.get("manifest.json"))) as {
      version_name: string;
    };
    expect(manifest.version_name).toBe(extensionBuild);
    expect(String(files.get("popup.js"))).toContain(digest);
    for (const name of [
      "popup.js",
      "background.js",
      "offscreen.js",
      "content.js",
    ])
      expect(String(files.get(name))).toContain(extensionBuild);
    for (const [, bytes] of files) expect(String(bytes)).not.toContain(P);
  });

  // The 2026-11-25 skew: a build that changed only the offscreen recorder
  // kept the manifest's version, so Chrome kept the old worker and nothing
  // asked it to reload.
  test("a change to any script but the popup is a new manifest", () => {
    const before = stampShell(shell()).extensionBuild;
    for (const name of ["background.js", "offscreen.js", "content.js"])
      expect(
        stampShell(shell({ [name]: `const b="${P}";/* changed */` }))
          .extensionBuild,
      ).not.toBe(before);
  });

  // 2026-12-18 18:55: a build that changed only the popup reloaded the
  // extension, closing the popup and ending what the worker held.
  test("a popup-only change is a new shell, not a new manifest", () => {
    const before = stampShell(shell());
    const overs: Record<string, string>[] = [
      { "popup.js": `const b="${P}",d="${D}";/* changed */` },
      { "popup.html": `<script src="popup.js" defer></script>` },
    ];
    for (const over of overs) {
      const after = stampShell(shell(over));
      expect(after.extensionBuild).toBe(before.extensionBuild);
      expect(after.digest).not.toBe(before.digest);
      expect(String(after.files.get("background.js"))).toBe(
        String(before.files.get("background.js")),
      );
    }
  });

  test("the shell's digest anywhere but the popup is refused", () => {
    expect(() =>
      stampShell(shell({ "background.js": `const d="${D}";` })),
    ).toThrow(/only the popup may/);
  });

  test("the same files are the same build, whatever their order", () => {
    const files = [...shell()];
    expect(stampShell(new Map(files.reverse())).digest).toBe(
      stampShell(shell()).digest,
    );
  });

  test("a manifest without the placeholder is refused", () => {
    expect(() =>
      stampShell(
        shell({ "manifest.json": JSON.stringify({ version_name: "1.0" }) }),
      ),
    ).toThrow(/version_name/);
  });
});
