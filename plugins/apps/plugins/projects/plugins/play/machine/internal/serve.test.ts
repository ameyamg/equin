import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveInside } from "./serve";

// Play serves only files that really lie inside the export folder: a name
// check alone would follow a symlink the repository commits.
const root = mkdtempSync(join(tmpdir(), "play-serve-"));
const exportDir = join(root, "build", "web");
mkdirSync(exportDir, { recursive: true });
writeFileSync(join(exportDir, "index.html"), "<html></html>");
writeFileSync(join(root, "secret"), "key");
symlinkSync(join(root, "secret"), join(exportDir, "key"));
symlinkSync(root, join(root, "build", "out"));

afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("resolveInside", () => {
  test("a file of the folder resolves to its real path", async () => {
    const got = await resolveInside(root, "build/web", "index.html");
    expect(typeof got).toBe("string");
    expect(String(got).endsWith("/build/web/index.html")).toBe(true);
  });

  test("a symlink out of the folder is refused", async () => {
    const got = await resolveInside(root, "build/web", "key");
    expect(got).toBeInstanceOf(Response);
    expect((got as Response).status).toBe(404);
  });

  test("an export folder that is itself a link elsewhere serves nothing", async () => {
    const got = await resolveInside(root, "build/out", "secret");
    expect(got).toBeInstanceOf(Response);
    expect(await (got as Response).text()).toContain("is a link out");
  });

  test("a missing file is not built", async () => {
    const got = await resolveInside(root, "build/web", "nope.js");
    expect(got).toBeInstanceOf(Response);
    expect(await (got as Response).text()).toContain("is not built");
  });
});
