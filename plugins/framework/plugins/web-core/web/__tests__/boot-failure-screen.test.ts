// @vitest-environment jsdom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type Mock,
} from "vitest";
import { REQUEST_GUARD_INSTALLED_GLOBAL } from "@plugins/primitives/plugins/networking/plugins/request-guard/core";
import { SHELL_REPORT_QUEUE_GLOBAL } from "@plugins/reports/plugins/crash/core";

// The boot-failure script lives inline in index.html (it must run with no
// module graph at all), so the test lifts it out of the shell and runs it.
const html = readFileSync(join(__dirname, "..", "index.html"), "utf8");
const source = /<script id="boot-failure">([\s\S]*?)<\/script>/.exec(html)?.[1];

/** Runs the shell's script over the document as it stands: its boot files. */
function run(): void {
  new Function(source!)();
}

function stylesheet(href: string): HTMLLinkElement {
  const link = document.createElement("link");
  link.rel = "stylesheet";
  link.href = href;
  document.head.appendChild(link);
  return link;
}

function moduleScript(): HTMLScriptElement {
  const s = document.createElement("script");
  s.type = "module";
  s.src = "/artifacts/web-core.entry.abc/index.js";
  document.body.appendChild(s);
  return s;
}

const PAGE_MAP = '{"imports":{"zod":"/artifacts/set.old/zod.js"}}';

function shellWith(importMap: string | null): string {
  const map =
    importMap === null ? "" : `<script type="importmap">${importMap}</script>`;
  return `<!doctype html><html><head>${map}</head><body></body></html>`;
}

const FILE_A = "http://x/artifacts/a.web.1/index.js";

/** How the server answers one request: a status (and body), or no answer. */
type Answer = { status: number; body?: string; headers?: HeadersInit } | "down";

/**
 * The server: the shell it answers now (an import map, or an Answer), each
 * failed file's answer (200 unless named), and every POST /api/reports.
 */
function serve(
  shell: string | null | Answer,
  files: Record<string, Answer> = {},
): {
  reports: () => unknown[];
  fetchMock: Mock;
} {
  const answer = (a: Answer): Promise<Response> =>
    a === "down"
      ? Promise.reject(new TypeError("Failed to fetch"))
      : Promise.resolve(
          new Response(a.body ?? "", { status: a.status, headers: a.headers }),
        );
  const fetchMock = vi.fn((url: string, _init?: { body?: string }) => {
    if (url === "/api/reports") return Promise.resolve(new Response("{}"));
    if (url === "http://x/home")
      return shell !== "down" && (typeof shell === "string" || shell === null)
        ? Promise.resolve(new Response(shellWith(shell)))
        : answer(shell);
    return answer(files[url] ?? { status: 200, body: "export {}" });
  });
  vi.stubGlobal("fetch", fetchMock);
  return {
    fetchMock,
    reports: () =>
      fetchMock.mock.calls
        .filter(([url]) => url === "/api/reports")
        .map(([, init]) => JSON.parse(init!.body!) as unknown),
  };
}

/** Lets the shell re-fetch and its comparison settle. */
async function settle(): Promise<void> {
  for (let i = 0; i < 10; i++) await Promise.resolve();
  await new Promise((r) => setTimeout(r, 0));
}

describe("boot-failure screen", () => {
  let reload: Mock;
  beforeEach(() => {
    document.head.innerHTML = `<script type="importmap">${PAGE_MAP}</script>`;
    document.body.innerHTML = '<div id="root"></div>';
    reload = vi.fn();
    vi.stubGlobal("location", {
      href: "http://x/home",
      hostname: "wt.localhost",
      reload,
    });
    sessionStorage.clear();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.spyOn(performance, "getEntriesByType").mockReturnValue([
      { name: FILE_A, responseStatus: 404 },
      { name: "http://x/artifacts/b.web.2/index.js", responseStatus: 200 },
    ] as unknown as PerformanceEntryList);
  });
  afterEach(() => {
    Reflect.deleteProperty(window, REQUEST_GUARD_INSTALLED_GLOBAL);
    Reflect.deleteProperty(window, SHELL_REPORT_QUEUE_GLOBAL);
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it("is present in the shell", () => {
    expect(source).toBeTruthy();
  });

  it("names the 404ing modules and reports when the served build is this page's", async () => {
    const { reports } = serve(PAGE_MAP, { [FILE_A]: { status: 404 } });
    const entry = moduleScript();
    run();
    entry.dispatchEvent(new Event("error"));
    await settle();
    const screen = document.getElementById("boot-failure-screen");
    expect(screen?.textContent).toContain("./equin build");
    expect(screen?.textContent).toContain("/artifacts/a.web.1/index.js");
    expect(screen?.textContent).not.toContain("b.web.2");
    expect(reports()).toHaveLength(1);
    expect(reports()[0]).toMatchObject({
      kind: "crash",
      source: "plugin-load",
    });
    expect(reload).not.toHaveBeenCalled();
  });

  // A tab holding the shell of a release since replaced: its files are gone,
  // the server serves another build — boot that one, nothing is broken.
  it("reloads into the served build when the page's build is no longer served", async () => {
    const { reports, fetchMock } = serve(
      '{"imports":{"zod":"/artifacts/set.new/zod.js"}}',
    );
    const entry = moduleScript();
    run();
    entry.dispatchEvent(new Event("error"));
    await settle();
    expect(fetchMock).toHaveBeenCalledWith("http://x/home", {
      cache: "no-store",
      credentials: "same-origin",
    });
    expect(reload).toHaveBeenCalledTimes(1);
    expect(document.getElementById("boot-failure-screen")).toBeNull();
    expect(reports()).toHaveLength(0);
  });

  it("shows the screen when the global stylesheet fails", async () => {
    const { reports } = serve(PAGE_MAP, { [FILE_A]: { status: 404 } });
    const link = stylesheet("/assets/style-abc.css");
    run();
    link.dispatchEvent(new Event("error"));
    await settle();
    const screen = document.getElementById("boot-failure-screen");
    // Visible even while the page is hidden waiting for that stylesheet.
    expect(screen?.style.display).toBe("block");
    expect(reports()).toHaveLength(1);
  });

  it("ignores errors of non-module elements", async () => {
    const { fetchMock } = serve(PAGE_MAP);
    run();
    const img = document.createElement("img");
    document.body.appendChild(img);
    img.dispatchEvent(new Event("error"));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.getElementById("boot-failure-screen")).toBeNull();
  });

  it("spells the request guard's and the crash collector's globals", () => {
    expect(source).toContain(REQUEST_GUARD_INSTALLED_GLOBAL);
    expect(source).toContain(SHELL_REPORT_QUEUE_GLOBAL);
  });

  // equin.ai/story adds a Google Fonts stylesheet once the app runs; a
  // visitor's blocker refusing it covered the working page with this screen.
  it("ignores a stylesheet added once the document was parsed", async () => {
    const { fetchMock } = serve(PAGE_MAP);
    run();
    stylesheet("/assets/late.css").dispatchEvent(new Event("error"));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.getElementById("boot-failure-screen")).toBeNull();
  });

  it("ignores a stylesheet of another origin", async () => {
    const { fetchMock } = serve(PAGE_MAP);
    const font = stylesheet("https://fonts.googleapis.com/css2?family=X");
    run();
    font.dispatchEvent(new Event("error"));
    await settle();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(document.getElementById("boot-failure-screen")).toBeNull();
  });

  // The global stylesheet can fail after the entry ran: the guard would
  // refuse a raw POST, so the report is queued for the app's crash collector.
  it("queues the report for the app once the request guard is installed", async () => {
    const { reports } = serve(PAGE_MAP, { [FILE_A]: { status: 404 } });
    const link = stylesheet("/assets/style-abc.css");
    run();
    Reflect.set(window, REQUEST_GUARD_INSTALLED_GLOBAL, true);
    link.dispatchEvent(new Event("error"));
    await settle();
    expect(document.getElementById("boot-failure-screen")).not.toBeNull();
    expect(reports()).toHaveLength(0);
    const queued: unknown = Reflect.get(window, SHELL_REPORT_QUEUE_GLOBAL);
    expect(queued).toEqual([
      expect.objectContaining({ kind: "crash", source: "plugin-load" }),
    ]);
  });
  // equin.ai, 2026-12-08: a visitor was told to run ./equin build.
  it("tells a public site's visitor the problem was reported, not how to rebuild", async () => {
    vi.stubGlobal("location", {
      href: "http://x/home",
      hostname: "equin.ai",
      reload,
    });
    const { reports } = serve(PAGE_MAP, { [FILE_A]: { status: 404 } });
    const entry = moduleScript();
    run();
    entry.dispatchEvent(new Event("error"));
    await settle();
    const screen = document.getElementById("boot-failure-screen");
    expect(screen?.textContent).toContain("missing on the server");
    expect(screen?.textContent).toContain("reported");
    expect(screen?.textContent).not.toContain("./equin");
    expect(reports()).toHaveLength(1);
  });

  it("says the server refused a file it answered with an error, and reports", async () => {
    const { reports } = serve(PAGE_MAP, {
      [FILE_A]: { status: 502, body: "backend unavailable: boot failed" },
    });
    const entry = moduleScript();
    run();
    entry.dispatchEvent(new Event("error"));
    await settle();
    const screen = document.getElementById("boot-failure-screen");
    expect(screen?.textContent).toContain("the server answered 502");
    expect(screen?.textContent).not.toContain("missing");
    expect(reports()).toHaveLength(1);
    expect(reload).not.toHaveBeenCalled();
  });

  describe("while the server is not answering", () => {
    beforeEach(() => {
      // Timers only: Resource Timing stays the test's mock.
      vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    });
    afterEach(() => {
      vi.useRealTimers();
    });

    async function flush(): Promise<void> {
      for (let i = 0; i < 20; i++) await Promise.resolve();
    }

    // equin.ai, 2026-12-08: the box rebooted, Cloudflare served the cached
    // shell and answered each chunk with its 521 page.
    it.each<[string, Answer, Answer]>([
      ["no answer at all", "down", "down"],
      [
        "the edge's 521 behind a cached shell",
        { status: 200 },
        { status: 521, body: "<html>521</html>" },
      ],
      ["the edge's 522", "down", { status: 522, body: "<html>522</html>" }],
      ["Caddy's empty 502", { status: 502 }, { status: 502 }],
      [
        "the gateway's hold",
        "down",
        { status: 503, body: "held", headers: { "X-Equin-Held": "1" } },
      ],
    ])(
      "waits on %s, then reloads once the server answers",
      async (_, shell, file) => {
        const shellAnswer: Answer =
          shell !== "down" && shell.status === 200
            ? { status: 200, body: shellWith(PAGE_MAP) }
            : shell;
        const { reports, fetchMock } = serve(shellAnswer, { [FILE_A]: file });
        const entry = moduleScript();
        run();
        entry.dispatchEvent(new Event("error"));
        await flush();
        const waiting = document.getElementById("boot-waiting-screen");
        expect(waiting?.textContent).toContain("The server isn't answering");
        expect(waiting?.textContent).toContain("continues on its own");
        expect(document.getElementById("boot-failure-screen")).toBeNull();
        // Still down at the next probe: still waiting.
        await vi.advanceTimersByTimeAsync(1_300);
        await flush();
        expect(reload).not.toHaveBeenCalled();
        // The server is back: the page boots again.
        serve(PAGE_MAP, {});
        await vi.advanceTimersByTimeAsync(2_500);
        await flush();
        expect(reload).toHaveBeenCalledTimes(1);
        expect(reports()).toHaveLength(0);
        expect(fetchMock).not.toHaveBeenCalledWith(
          "/api/reports",
          expect.anything(),
        );
      },
    );

    it("does not ask while the tab is hidden", async () => {
      serve("down");
      const entry = moduleScript();
      run();
      entry.dispatchEvent(new Event("error"));
      await flush();
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("hidden");
      const back = serve(PAGE_MAP, {});
      await vi.advanceTimersByTimeAsync(60_000);
      await flush();
      expect(back.fetchMock).not.toHaveBeenCalled();
      vi.spyOn(document, "visibilityState", "get").mockReturnValue("visible");
      document.dispatchEvent(new Event("visibilitychange"));
      await flush();
      expect(reload).toHaveBeenCalledTimes(1);
    });
  });

  // Files that answer at once: a blip already over. Reload once; a second
  // failure of the same build means they load and still fail.
  it("reloads once when every file answers, then reports the same build failing again", async () => {
    const { reports } = serve(PAGE_MAP, {});
    const entry = moduleScript();
    run();
    entry.dispatchEvent(new Event("error"));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(reports()).toHaveLength(0);
    // The reloaded page fails the same way.
    document.body.innerHTML = '<div id="root"></div>';
    const again = moduleScript();
    run();
    again.dispatchEvent(new Event("error"));
    await settle();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(
      document.getElementById("boot-failure-screen")?.textContent,
    ).toContain("could not run them");
    expect(reports()).toHaveLength(1);
  });
});
