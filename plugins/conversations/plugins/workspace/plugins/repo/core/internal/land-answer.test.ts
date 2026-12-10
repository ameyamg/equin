import { describe, expect, test } from "bun:test";
import {
  formatLandAnswer,
  readLandAnswer,
  type LandAnswer,
} from "./land-answer";

describe("land answer", () => {
  test.each<LandAnswer>([
    {
      kind: "landed",
      projectName: "game",
      sha: "b07639cb914aaa5e94568c76c2702b96521a1056",
      subject: 'Script pass: "plain" lines (all of them)',
    },
    { kind: "refused", message: "The check failed: `check` …\n\nmore" },
    { kind: "crashed", landId: "land-1-abc", why: "exit 137 (killed)" },
  ])("round-trips %#", (answer) => {
    expect(readLandAnswer(formatLandAnswer(answer))).toEqual(answer);
  });
});
