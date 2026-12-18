import { describe, expect, test } from "bun:test";
import { pinnedHostLines } from "./known-hosts";

describe("pinnedHostLines (ssh-keygen -F output → the pin)", () => {
  test("plain, hashed and several key types become plain lines for the host", () => {
    const out = [
      "# Host 192.168.1.49 found: line 12",
      "192.168.1.49 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIabc me@mac",
      "# Host 192.168.1.49 found: line 13",
      "|1|c2FsdA==|aGFzaA== ecdsa-sha2-nistp256 AAAAE2VjZHNh+/x=",
      "",
    ].join("\n");
    expect(pinnedHostLines(out, "192.168.1.49")).toEqual([
      "192.168.1.49 ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIabc",
      "192.168.1.49 ecdsa-sha2-nistp256 AAAAE2VjZHNh+/x=",
    ]);
  });

  test("a port keeps its [host]:port spelling; a multi-name field is narrowed to it", () => {
    expect(
      pinnedHostLines(
        "[ms-a2]:2222,[192.168.1.49]:2222 ssh-rsa AAAAB3Nza",
        "[ms-a2]:2222",
      ),
    ).toEqual(["[ms-a2]:2222 ssh-rsa AAAAB3Nza"]);
  });

  test("marker lines, comments, junk and nothing found pin nothing", () => {
    expect(
      pinnedHostLines(
        [
          "# Host h found: line 1",
          "@revoked h ssh-ed25519 AAAAC3Nza",
          "@cert-authority h ssh-ed25519 AAAAC3Nza",
          "h not-a-key-type AAAA",
          "h ssh-ed25519 not base64!",
          "h ssh-ed25519",
        ].join("\n"),
        "h",
      ),
    ).toEqual([]);
    expect(pinnedHostLines("", "h")).toEqual([]);
  });

  test("the same key listed twice is pinned once", () => {
    expect(
      pinnedHostLines("h ssh-ed25519 AAAAC3\n|1|x|y ssh-ed25519 AAAAC3\n", "h"),
    ).toEqual(["h ssh-ed25519 AAAAC3"]);
  });
});
