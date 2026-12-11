/**
 * The playing page's presence rides the live runtime's reconnect linger:
 * `jukebox.page-presence` served on a real resource runtime (the harness's
 * fake sockets), its subscription dropped by a socket close with no
 * `pagehide` and no `unsub-tab`. The page is reported gone only once the
 * linger passed with no reconnect; a reconnect within it keeps the place.
 */

import { describe, expect, test } from "bun:test";
import { serveValueOn } from "@plugins/network/plugins/live/core";
import {
  createHarness,
  SOCKET_LINGER_MS,
  withFakeClock,
} from "@plugins/network/plugins/live/plugins/resource-runtime/core/testing";
import { jukeboxPagePresence } from "../../core";
import { pagePresenceOptions } from "./presence";

const TAB = "tab-1";
const PAGE = "page-a";

function served() {
  const h = createHarness({ sockets: 2 });
  const gone: string[] = [];
  serveValueOn(
    h.runtime,
    jukeboxPagePresence,
    pagePresenceOptions({
      holdsPlace: async () => true,
      gone: async (pageId) => gone.push(pageId),
    }),
    { sources: "db+external" },
  );
  /** The tab's whole set (its presence) subscribed on `socket`. */
  const hold = (socket: number) =>
    h.subscribeBatch(
      [{ key: jukeboxPagePresence.key, params: { pageId: PAGE } }],
      { socket, tabId: TAB },
    );
  return { h, gone, hold };
}

describe("jukebox.page-presence", () => {
  test("a socket that drops without a word: the page is gone once the linger passed", async () => {
    await withFakeClock(async (clock) => {
      const { h, gone, hold } = served();
      await hold(0);
      h.closeSocket(0);
      await clock.advance(SOCKET_LINGER_MS - 1);
      expect(gone).toEqual([]);
      await clock.advance(1);
      expect(gone).toEqual([PAGE]);
    });
  });

  test("a page that reconnects within the linger keeps its place", async () => {
    await withFakeClock(async (clock) => {
      const { h, gone, hold } = served();
      await hold(0);
      h.closeSocket(0);
      await clock.advance(SOCKET_LINGER_MS / 2);
      await hold(1);
      await clock.advance(SOCKET_LINGER_MS * 2);
      expect(gone).toEqual([]);
    });
  });

  test("the page leaving (unsub-tab on pagehide) ends it at once", async () => {
    const { h, gone, hold } = served();
    await hold(0);
    await h.unsubTab(TAB);
    expect(gone).toEqual([PAGE]);
  });
});
