/**
 * Mobile view from the extension (`core/mobile-view.ts`): the tab drawn as a
 * phone's AND at a phone's size.
 *
 * On: the tab moves into a `popup` window of its own (moving keeps its page —
 * no reload), sized so the page is the Phone device size (its height capped
 * to the screen) — a normal window stops at ~500px wide — and the page's own
 * Mobile view is turned on (input-mode's `MOBILE_VIEW_EVENT`). Off: the page
 * is turned back, and the tab moves back where it was (its old window and
 * place, or a new normal window when that one has closed).
 *
 * The page's Mobile view is the one truth: a watcher script in the page
 * reports it turning off (the in-app switch), and the tab is moved back then
 * too — the phone window has no toolbar, so the in-app switch is the way out
 * of it. The watcher goes with the page on a navigation or reload, so it is
 * injected again each time the tab completes a load.
 */
import { deviceSize } from "@plugins/primitives/plugins/dom/plugins/device-sizes/core";
import {
  MOBILE_VIEW_ATTRIBUTE,
  MOBILE_VIEW_EVENT,
} from "@plugins/primitives/plugins/dom/plugins/input-mode/core";
import {
  MobileViewCommandSchema,
  mobileViewRestoreKey,
  WindowRestoreSchema,
  type MobileViewState,
  type WindowRestore,
} from "../core/mobile-view";
import { sizeRefusalText } from "../core/viewport";
import {
  chrome,
  messageType,
  onMessageAsync,
  permitted,
  stamped,
} from "./chrome-api";
import { measureTab } from "./measure";
import { sizeWindow } from "./window-size";

const PAGE_OFF = "mobile-view.page-off";

/** The tab's Mobile view, read off the page's `<html>` stamp. */
export async function readMobileView(tabId: number): Promise<MobileViewState> {
  let stamp: string | null | undefined;
  try {
    const [injected] = await permitted("scripting").executeScript({
      target: { tabId },
      args: [MOBILE_VIEW_ATTRIBUTE] as [string],
      func: (attribute: string): string | null =>
        document.documentElement.getAttribute(attribute),
    });
    stamp = injected?.result;
  } catch (err) {
    // Chrome lets no extension script its own pages (chrome://, the Web
    // Store): no Mobile view there. Anything else is a real failure.
    if (!isUnscriptable(err)) throw err;
    return { kind: "unsupported" };
  }
  if (stamp === "on" || stamp === "off")
    return { kind: "ready", on: stamp === "on" };
  // No stamp: not an equin page (or one still booting).
  return { kind: "unsupported" };
}

/** Chrome's refusal to script a page it keeps from every extension. */
function isUnscriptable(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err);
  return (
    text.includes("Cannot access") ||
    text.includes("cannot be scripted") ||
    text.includes("Missing host permission")
  );
}

/** Turn the page's own Mobile view on or off (its store is the owner). */
async function setPageMobileView(tabId: number, on: boolean): Promise<void> {
  await permitted("scripting").executeScript({
    target: { tabId },
    world: "MAIN",
    args: [MOBILE_VIEW_EVENT, on ? "on" : "off"] as [string, string],
    func: (event: string, detail: string) => {
      window.dispatchEvent(new CustomEvent(event, { detail }));
    },
  });
}

/**
 * Watch the page's stamp; once it reads `off`, tell the worker (once). A
 * watcher injected again replaces the previous one.
 */
async function watchPage(tabId: number): Promise<void> {
  await permitted("scripting").executeScript({
    target: { tabId },
    args: [MOBILE_VIEW_ATTRIBUTE, stamped({ type: PAGE_OFF })] as [
      string,
      { type: string },
    ],
    func: (attribute: string, message: { type: string }) => {
      const key = "__equinMobileViewWatch";
      const held = window as unknown as Record<string, MutationObserver>;
      held[key]?.disconnect();
      const root = document.documentElement;
      const observer = new MutationObserver(() => {
        if (root.getAttribute(attribute) !== "off") return;
        observer.disconnect();
        // The script's own global, never the module's import: this function
        // runs serialized in the page, where no import binding exists.
        const ext = (
          globalThis as unknown as {
            chrome: { runtime: { sendMessage(m: unknown): Promise<unknown> } };
          }
        ).chrome;
        void ext.runtime.sendMessage(message);
      });
      observer.observe(root, {
        attributes: true,
        attributeFilter: [attribute],
      });
      held[key] = observer;
    },
  });
}

async function readRestore(tabId: number): Promise<WindowRestore | null> {
  const key = mobileViewRestoreKey(tabId);
  const raw = (await permitted("storage").session.get(key))[key];
  return raw === undefined ? null : WindowRestoreSchema.parse(raw);
}

async function on(tabId: number): Promise<void> {
  const tab = await chrome.tabs.get(tabId);
  if (Math.abs((await chrome.tabs.getZoom(tabId)) - 1) > 1e-3)
    throw new Error(sizeRefusalText("zoomed"));
  if ((await readRestore(tabId)) === null) {
    const from = await chrome.windows.get(tab.windowId);
    const restore: WindowRestore = {
      windowId: tab.windowId,
      index: tab.index,
    };
    await permitted("storage").session.set({
      [mobileViewRestoreKey(tabId)]: restore,
    });
    const phone = deviceSize("Phone");
    const win = await chrome.windows.create({
      tabId,
      type: "popup",
      width: phone.w,
      height: phone.h,
      left: from.left,
      top: from.top,
      focused: true,
    });
    if (win.id === undefined)
      throw new Error("Chrome made the phone window without an id.");
    // The page as tall as the phone, or as the screen lets it be.
    const measure = await measureTab(tabId);
    const chromeHeight =
      (win.height ?? measure.innerHeight) - measure.innerHeight;
    const page = {
      width: phone.w,
      height: Math.min(phone.h, measure.workArea.height - chromeHeight),
    };
    await sizeWindow(tabId, { id: win.id, state: "normal" }, page);
  }
  await setPageMobileView(tabId, true);
  await watchPage(tabId);
}

/** Move the tab back where it was; nothing when Mobile view never moved it. */
async function moveBack(tabId: number): Promise<void> {
  const restore = await readRestore(tabId);
  if (restore === null) return;
  await permitted("storage").session.remove(mobileViewRestoreKey(tabId));
  const home = await chrome.windows.get(restore.windowId).then(
    (w) => w,
    () => null,
  );
  if (home === null) {
    // Its window has closed since: a normal window of its own.
    await chrome.windows.create({ tabId, type: "normal", focused: true });
    return;
  }
  await chrome.tabs.move(tabId, {
    windowId: restore.windowId,
    index: restore.index,
  });
  await chrome.tabs.update(tabId, { active: true });
  await chrome.windows.update(restore.windowId, { focused: true });
}

/** Turn the tab's Mobile view off and move it back. */
export async function mobileViewOff(tabId: number): Promise<void> {
  await setPageMobileView(tabId, false);
  await moveBack(tabId);
}

/** The tabs Mobile view moved into a phone window, by their restore records
 *  (what an extension reload would lose). */
export async function mobileViewTabs(): Promise<number[]> {
  const prefix = mobileViewRestoreKey(0).slice(0, -1);
  return Object.keys(await permitted("storage").session.get(null))
    .filter((key) => key.startsWith(prefix))
    .map((key) => Number(key.slice(prefix.length)));
}

/**
 * The worker's half: the popup's switch, the page turning Mobile view off by
 * itself, the watcher re-injected after each load, and a closed tab's record
 * dropped. Call once, at the worker's top level (MV3 listeners).
 */
export function installMobileView(
  serial: <T>(work: () => Promise<T>) => Promise<T>,
): void {
  onMessageAsync(
    (m) => messageType(m) === "mobile-view.set",
    async (message) => {
      const cmd = MobileViewCommandSchema.parse(message);
      await serial(() => (cmd.on ? on(cmd.tabId) : mobileViewOff(cmd.tabId)));
      return { ok: true };
    },
  );
  onMessageAsync(
    (m) => messageType(m) === PAGE_OFF,
    async (_message, sender) => {
      const tabId = sender.tab?.id;
      if (tabId === undefined)
        throw new Error("A Mobile view report came from no tab.");
      await serial(() => moveBack(tabId));
      return null;
    },
  );
  chrome.tabs.onUpdated.addListener((tabId, change) => {
    if (change.status !== "complete") return;
    void serial(async () => {
      if ((await readRestore(tabId)) !== null) await watchPage(tabId);
    });
  });
  chrome.tabs.onRemoved.addListener((tabId) => {
    void serial(() =>
      permitted("storage").session.remove(mobileViewRestoreKey(tabId)),
    );
  });
}
