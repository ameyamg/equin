import { describe, expect, test } from "bun:test";
import { inPersonPlace, storedFactOf } from "./fact";

describe("inPersonPlace", () => {
  test("a video call is no place: its URL, or its service as the whole place", () => {
    expect(inPersonPlace("Google Meet")).toBeUndefined();
    expect(inPersonPlace("zoom")).toBeUndefined();
    expect(
      inPersonPlace("Google Meet https://meet.google.com/pqu-wpvp-anf"),
    ).toBeUndefined();
    expect(inPersonPlace("  ")).toBeUndefined();
  });
  test("somewhere to go is kept", () => {
    expect(inPersonPlace(" Studio 4, Lyon ")).toBe("Studio 4, Lyon");
    expect(inPersonPlace("Meeting room Zoom (2nd floor)")).toBe(
      "Meeting room Zoom (2nd floor)",
    );
  });
  test("the model's video-call place is not stored", () => {
    const f = storedFactOf(
      {
        kind: "booking",
        title: "Call",
        startsAt: { date: "2026-12-08", time: "18:00" },
        allDay: false,
        place: "Google Meet",
        type: "other",
      },
      "Europe/Paris",
      new Date("2026-12-08T16:00:00Z"),
    );
    expect("place" in f).toBe(false);
  });
});
