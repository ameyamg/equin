import { describe, expect, test } from "bun:test";
import { serviceManagerKind } from "./manager-kind";

describe("serviceManagerKind", () => {
  test("macOS has launchd", async () => {
    expect(
      await serviceManagerKind({
        platform: "darwin",
        uid: 501,
        exists: async () => false,
      }),
    ).toEqual({ kind: "launchd" });
  });
  test("Linux with a running user manager has systemd", async () => {
    expect(
      await serviceManagerKind({
        platform: "linux",
        uid: 1000,
        exists: async (p) => p === "/run/user/1000/systemd/private",
      }),
    ).toEqual({ kind: "systemd" });
  });
  test("Linux with no user manager (a container, WSL with systemd off) has none", async () => {
    const kind = await serviceManagerKind({
      platform: "linux",
      uid: 1000,
      exists: async () => false,
    });
    expect(kind.kind).toBe("none");
  });
  test("another user's manager does not count", async () => {
    expect(
      (
        await serviceManagerKind({
          platform: "linux",
          uid: 1000,
          exists: async (p) => p === "/run/user/1001/systemd/private",
        })
      ).kind,
    ).toBe("none");
  });
  test("an unsupported OS has none", async () => {
    expect(
      (
        await serviceManagerKind({
          platform: "win32",
          uid: -1,
          exists: async () => true,
        })
      ).kind,
    ).toBe("none");
  });
});
