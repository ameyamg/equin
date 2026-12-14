import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { act, cleanup, renderHook } from "@testing-library/react";
import type { ReactNode } from "react";
import { TransportProvider } from "@plugins/primitives/plugins/networking/web";
import { testTransport } from "@plugins/primitives/plugins/networking/web/testing";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { Apps, setFocusedApp } from "@plugins/apps-core/web";
import { setLiveStore } from "@plugins/primitives/plugins/pane/web";
import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { defaultStore } from "@plugins/primitives/plugins/pane/web/testing";
import {
  PLAIN_GESTURE,
  runActivation,
} from "@plugins/primitives/plugins/link-gesture/core";
import { SurfaceIdContext } from "@plugins/primitives/plugins/scope/plugins/surface-id/web";
import { TabsProvider, useTabs } from "../internal/use-tabs";
import { useActivateApp } from "../internal/use-activate-app";
import { pagePlacementRegistry } from "../internal/placement-registry";
import { symbol } from "@plugins/ui/plugins/icons/core";

// A SWITCHER'S PICK OPENS WHERE THE MODE SAYS.
//
// On the desktop the top-left launcher sits outside every window; its pick
// used to swap the focused window's app (or open a window). A mode declaring
// `switcherPickMode` (the desktop → solo) makes such a pick open the app in a
// new tab under that mode — full screen, as from any app. A switcher inside a
// window still swaps that window in place.

/** Minimal in-memory Storage — jsdom's sessionStorage under vitest is inert. */
class MemoryStorage implements Storage {
  private store = new Map<string, string>();
  get length() {
    return this.store.size;
  }
  clear() {
    this.store.clear();
  }
  getItem(k: string) {
    return this.store.has(k) ? this.store.get(k)! : null;
  }
  key(i: number) {
    return [...this.store.keys()][i] ?? null;
  }
  removeItem(k: string) {
    this.store.delete(k);
  }
  setItem(k: string, v: string) {
    this.store.set(k, String(v));
  }
}

const pagesApp = defineApp({
  id: "pages",
  name: "Pages",
  basePath: "/pages",
  icon: symbol("home"),
});
const storyApp = defineApp({
  id: "story",
  name: "Story",
  basePath: "/story",
  icon: symbol("home"),
});

const plugin = {
  id: "tabs-activate-pick-mode-test",
  description: "fake apps for the switcher pick-mode suite",
  contributions: [
    Apps.App({ app: pagesApp, component: () => null }),
    Apps.App({ app: storyApp, component: () => null }),
  ],
} as unknown as LoadedPlugin;

const composition = { id: "test", home: "pages" };

function useHarness() {
  return { tabs: useTabs(), activate: useActivateApp() };
}

/** Draws its children inside the focused tab, as a window's own chrome is. */
function InFocusedTab({ children }: { children: ReactNode }) {
  const { focusedTabId } = useTabs();
  return (
    <SurfaceIdContext.Provider value={focusedTabId}>
      {children}
    </SurfaceIdContext.Provider>
  );
}

async function mount(where: "outside" | "in-tab") {
  const rendered = renderHook(() => useHarness(), {
    wrapper: ({ children }: { children: ReactNode }) => (
      <TransportProvider transport={testTransport()}>
        <PluginProvider plugins={[plugin]} composition={composition}>
          <TabsProvider>
            {where === "in-tab" ? (
              <InFocusedTab>{children}</InFocusedTab>
            ) : (
              children
            )}
          </TabsProvider>
        </PluginProvider>
      </TransportProvider>
    ),
  });
  await act(async () => {});
  return rendered.result;
}

let uninstallPlacements: () => void;

beforeEach(() => {
  const mem = new MemoryStorage();
  Object.defineProperty(window, "sessionStorage", {
    value: mem,
    configurable: true,
  });
  Object.defineProperty(globalThis, "sessionStorage", {
    value: mem,
    configurable: true,
  });
  setFocusedApp(undefined);
  window.history.replaceState(null, "", "/pages");
  uninstallPlacements = pagePlacementRegistry.install({
    defaultId: "docked",
    ids: new Set(["docked", "desktop", "solo"]),
    newTabFollows: new Set(["desktop"]),
    appThemeScope: new Set(["docked", "solo"]),
    ownsChrome: new Set(["desktop", "solo"]),
    allowsEmpty: new Set(["desktop"]),
    showsUnfocused: new Set(["desktop"]),
    switcherPickMode: new Map([["desktop", "solo"]]),
  });
});

afterEach(() => {
  cleanup();
  uninstallPlacements();
  setFocusedApp(undefined);
  setLiveStore(defaultStore);
  window.history.replaceState(null, "", "/");
});

function apps(hook: { current: ReturnType<typeof useHarness> }) {
  return hook.current.tabs.tabs.map((t) => t.appId);
}

function focusedApp(hook: { current: ReturnType<typeof useHarness> }) {
  const { tabs, focusedTabId } = hook.current.tabs;
  return tabs.find((t) => t.tabId === focusedTabId)?.appId;
}

async function pickStory(hook: { current: ReturnType<typeof useHarness> }) {
  await act(async () => {
    runActivation(
      hook.current.activate({
        id: "story",
        app: storyApp,
        surfaceMode: undefined,
      }),
      PLAIN_GESTURE,
    );
  });
}

describe("useActivateApp in a mode declaring where picks open", () => {
  it("a pick outside every tab opens a new tab in that mode, coming from this one", async () => {
    const hook = await mount("outside");
    await act(async () => hook.current.tabs.setMode("desktop"));
    expect(apps(hook)).toEqual(["pages"]);

    await pickStory(hook);

    expect(apps(hook)).toEqual(["pages", "story"]);
    expect(focusedApp(hook)).toBe("story");
    expect(hook.current.tabs.mode).toBe("solo");
    expect(hook.current.tabs.previousMode).toBe("desktop");
  });

  it("a pick inside a tab swaps that tab in place, in the same mode", async () => {
    const hook = await mount("in-tab");
    await act(async () => hook.current.tabs.setMode("desktop"));

    await pickStory(hook);

    expect(apps(hook)).toEqual(["story"]);
    expect(hook.current.tabs.mode).toBe("desktop");
  });
});

describe("useActivateApp in a mode declaring nothing", () => {
  it("a pick outside every tab swaps the focused tab", async () => {
    const hook = await mount("outside");
    expect(hook.current.tabs.mode).toBe("docked");

    await pickStory(hook);

    expect(apps(hook)).toEqual(["story"]);
    expect(hook.current.tabs.mode).toBe("docked");
  });
});
