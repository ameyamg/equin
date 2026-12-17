import { describe, expect, it } from "bun:test";
import {
  scrollAnchorMovedFingerprint,
  type ScrollAnchorMovedPayload,
} from "./scroll-anchor-moved-kind";

const inbox = {
  element: "div — Toggle Sidebar · / · Today · Social",
  owner:
    "MailScreen@plugins/apps/plugins/mail/plugins/threads/web/components/mail-screen.tsx:186",
  source: "plugins/layouts/plugins/miller/web/components/column.tsx:118",
};

function fault(
  scroller: ScrollAnchorMovedPayload["scroller"],
  pressed: ScrollAnchorMovedPayload["pressed"],
): ScrollAnchorMovedPayload {
  return {
    scroller,
    pressed,
    peakBy: -1.5,
    peakAt: 30,
    finalBy: -1,
    devicePixelRatio: 2,
    releasedAt: 80,
    ended: "settled",
    framesWatched: 40,
    truncated: false,
    frames: [],
    message: "",
  };
}

describe("scrollAnchorMovedFingerprint", () => {
  it("is one per scroller, whatever row or part of a row was pressed", async () => {
    // Mail's Inbox, 2026-12-17: five rows pressed, five reports.
    const pressed = [
      {
        element: "div — 1 new · LinkedIn",
        owner: "BundleRow@bundle-row.tsx:137",
      },
      { element: "span — · Salomon", owner: "BundleRow@bundle-row.tsx:138" },
      {
        element: "span — Wed 23 Dec · Day trip",
        owner: "TripRow@trip-row.tsx:40",
      },
      { element: "span — WisdPi", owner: "ParcelRow@parcel-row.tsx:167" },
    ];
    const prints = await Promise.all(
      pressed.map((p) => scrollAnchorMovedFingerprint(fault(inbox, p))),
    );
    expect(new Set(prints).size).toBe(1);
  });

  it("tells scrollers apart", async () => {
    const row = { element: "button — x", owner: "Row@row.tsx:1" };
    const other = { ...inbox, owner: "ThreadView@thread-view.tsx:12" };
    expect(await scrollAnchorMovedFingerprint(fault(inbox, row))).not.toBe(
      await scrollAnchorMovedFingerprint(fault(other, row)),
    );
  });
});
