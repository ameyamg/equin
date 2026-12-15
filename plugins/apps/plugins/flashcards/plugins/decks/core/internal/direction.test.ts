import { describe, expect, test } from "bun:test";
import { answerFacesOf } from "./direction";

describe("answerFacesOf", () => {
  test("no pick yet: every face of the direction, and nothing outside it", () => {
    const faces = answerFacesOf({
      showFaces: ["word"],
      recallFaces: ["english", "sitelen-pona"],
      answerFaces: null,
    });
    expect([...faces].sort()).toEqual(["english", "sitelen-pona", "word"]);
    expect(faces.has("sitelen-sitelen")).toBe(false);
  });

  test("a pick, even an empty one, is the faces", () => {
    expect([
      ...answerFacesOf({
        showFaces: ["word"],
        recallFaces: ["english"],
        answerFaces: ["sitelen-sitelen"],
      }),
    ]).toEqual(["sitelen-sitelen"]);
    expect(
      answerFacesOf({
        showFaces: ["word"],
        recallFaces: ["english"],
        answerFaces: [],
      }).size,
    ).toBe(0);
  });
});
