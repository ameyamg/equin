import { describe, expect, test } from "bun:test";
import { ghUnreachableDetail } from "./gh-api";

describe("ghUnreachableDetail", () => {
  test("gh's DNS failure is unreachable (report-1797323411-58wxhu)", () => {
    expect(
      ghUnreachableDetail(
        "error connecting to api.github.com\ncheck your internet connection or https://githubstatus.com\n",
      ),
    ).toBe("error connecting to api.github.com");
  });

  test("Go's dial errors are unreachable", () => {
    for (const stderr of [
      'Get "https://api.github.com/repos/a/b/hooks": dial tcp: lookup api.github.com: no such host',
      'Get "https://api.github.com/x": dial tcp 140.82.121.6:443: connect: network is unreachable',
      'Get "https://api.github.com/x": dial tcp 140.82.121.6:443: connect: no route to host',
    ])
      expect(ghUnreachableDetail(stderr)).not.toBeNull();
  });

  test("an answer from GitHub is never unreachable", () => {
    for (const stderr of [
      "gh: Not Found (HTTP 404)",
      "gh: Server Error (HTTP 502)",
      "gh: Validation Failed (HTTP 422)\nconnection refused somewhere in a body",
    ])
      expect(ghUnreachableDetail(stderr)).toBeNull();
  });

  test("a reset mid-request may have been answered: not claimed", () => {
    expect(
      ghUnreachableDetail(
        "read tcp 192.168.1.8:61039->20.250.119.72:443: read: connection reset by peer",
      ),
    ).toBeNull();
  });
});
