import { FRAME_PROTOCOL } from "./protocol";

/**
 * The frame agent: the content side of the channel (`protocol.ts`). Every
 * HTML document a content route serves gets it injected as the first script
 * of its `<head>` (`injectFrameAgent`, run by the endpoints primitive for
 * every `{ content }` route, so no route can forget it). It waits for the
 * parent's `connect` and then answers the closed set of requests on the port
 * it was handed.
 *
 * **Self-contained by construction**: `installFrameAgent` is serialized with
 * `Function.prototype.toString` and run in the content document's realm, so it
 * may reference nothing outside its own body — no imports, no module
 * bindings (the protocol id is passed in). `frame-agent.test.ts` holds it to
 * that.
 *
 * The agent trusts nothing either: a request it cannot read is answered with
 * an error, and it only ever touches its own document's custom properties,
 * scroll offsets, `resize` event and (on request) its origin's web storage.
 */
export function installFrameAgent(
  win: Window & typeof globalThis,
  protocol: string,
): void {
  const doc = win.document;
  const SCREEN_HEIGHT_VAR = "--prototype-screen-height";
  const RESTORE_DEADLINE_MS = 5000;
  const READER_INPUTS = ["wheel", "touchstart", "keydown", "pointerdown"];
  const ACTIVITY_INPUTS = ["pointermove", "pointerdown", "keydown", "wheel"];
  const ACTIVITY_EVERY_MS = 100;

  type Locator =
    | { kind: "root" }
    | { kind: "id"; id: string }
    | { kind: "path"; path: number[] };
  type Place = { locator: Locator; top: number; left: number };

  let port: MessagePort | null = null;
  let stopRestore: (() => void) | null = null;
  let stopWatch: (() => void) | null = null;
  let stopPick: (() => void) | null = null;

  function post(message: unknown): void {
    port?.postMessage(message);
  }

  function heights(): {
    scrollHeight: number;
    contentHeight: number;
    innerHeight: number;
  } {
    const root = doc.documentElement;
    let content = 0;
    const body = doc.body as HTMLElement | null;
    if (body) {
      for (const child of Array.from(body.children)) {
        const r = child.getBoundingClientRect();
        if (r.bottom > content) content = r.bottom;
      }
      content += win.scrollY;
      const margin = parseFloat(win.getComputedStyle(body).marginBottom);
      if (margin > 0) content += margin;
    }
    return {
      scrollHeight: root.scrollHeight,
      contentHeight: Math.ceil(content),
      innerHeight: win.innerHeight,
    };
  }

  function setScreenHeight(px: number): void {
    const value = String(px) + "px";
    const style = doc.documentElement.style;
    if (style.getPropertyValue(SCREEN_HEIGHT_VAR) === value) return;
    style.setProperty(SCREEN_HEIGHT_VAR, value);
    win.dispatchEvent(new Event("resize"));
  }

  function setVars(vars: Record<string, unknown>): void {
    const style = doc.documentElement.style;
    for (const name of Object.keys(vars)) {
      const value = vars[name];
      if (typeof value !== "string" || !/^[a-zA-Z0-9_-]+$/.test(name)) {
        throw new Error("setVars: bad var " + name);
      }
      const prop = "--" + name;
      if (value === "") style.removeProperty(prop);
      else if (style.getPropertyValue(prop) !== value) {
        style.setProperty(prop, value);
      }
    }
  }

  function locatorOf(el: Element): Locator {
    if (el.id !== "") return { kind: "id", id: el.id };
    const path: number[] = [];
    let node: Element = el;
    while (node.parentElement) {
      path.unshift(
        Array.prototype.indexOf.call(node.parentElement.children, node),
      );
      node = node.parentElement;
    }
    return { kind: "path", path };
  }

  function resolve(locator: Locator): Element | null {
    if (locator.kind === "root") return doc.scrollingElement;
    if (locator.kind === "id") return doc.getElementById(locator.id);
    let node: Element | undefined = doc.documentElement;
    for (const i of locator.path) node = node?.children[i];
    return node ?? null;
  }

  function captureScroll(): Place[] {
    const places: Place[] = [];
    const root = doc.scrollingElement;
    if (root && (root.scrollTop !== 0 || root.scrollLeft !== 0)) {
      places.push({
        locator: { kind: "root" },
        top: root.scrollTop,
        left: root.scrollLeft,
      });
    }
    for (const el of Array.from(doc.querySelectorAll("body *"))) {
      if (el.scrollTop === 0 && el.scrollLeft === 0) continue;
      places.push({
        locator: locatorOf(el),
        top: el.scrollTop,
        left: el.scrollLeft,
      });
    }
    return places;
  }

  function restoreScroll(places: Place[]): () => void {
    let pending = places;
    let stopped = false;
    const scrollOne = (place: Place): boolean => {
      const el = resolve(place.locator);
      if (!el) return false;
      el.scrollTop = place.top;
      el.scrollLeft = place.left;
      return (
        Math.abs(el.scrollTop - place.top) <= 1 &&
        Math.abs(el.scrollLeft - place.left) <= 1
      );
    };
    const apply = (): void => {
      pending = pending.filter((place) => !scrollOne(place));
      if (pending.length === 0) stop();
    };
    const observer = new win.MutationObserver(apply);
    const deadline = win.setTimeout(() => stop(), RESTORE_DEADLINE_MS);
    function stop(): void {
      if (stopped) return;
      stopped = true;
      observer.disconnect();
      doc.removeEventListener("load", apply, true);
      for (const type of READER_INPUTS)
        doc.removeEventListener(type, stop, true);
      win.clearTimeout(deadline);
    }
    if (pending.length === 0) return stop;
    observer.observe(doc.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    });
    doc.addEventListener("load", apply, true);
    for (const type of READER_INPUTS) {
      doc.addEventListener(type, stop, { capture: true, passive: true });
    }
    apply();
    return stop;
  }

  function watchHeight(): () => void {
    let frame: number | null = null;
    let last = "";
    const report = (): void => {
      if (frame !== null) return;
      frame = win.requestAnimationFrame(() => {
        frame = null;
        const h = heights();
        const key = JSON.stringify(h);
        if (key === last) return;
        last = key;
        post({ event: "height", heights: h });
      });
    };
    const resize = new win.ResizeObserver(report);
    resize.observe(doc.documentElement);
    if (doc.body) resize.observe(doc.body);
    const mutation = new win.MutationObserver(report);
    mutation.observe(doc.documentElement, {
      subtree: true,
      childList: true,
      attributes: true,
      characterData: true,
    });
    doc.addEventListener("load", report, true);
    report();
    return () => {
      resize.disconnect();
      mutation.disconnect();
      doc.removeEventListener("load", report, true);
      if (frame !== null) win.cancelAnimationFrame(frame);
    };
  }

  function settle(): Promise<null> {
    return new Promise((done) => {
      let n = 0;
      const tick = (): void => {
        n += 1;
        if (n >= 3) done(null);
        else win.requestAnimationFrame(tick);
      };
      win.requestAnimationFrame(tick);
    });
  }

  // ── Pick mode ─────────────────────────────────────────────────────────
  // The app's element picker cannot reach into this document (another
  // origin), so while it is armed this document picks for itself and reports
  // what it finds; the app draws the highlight and builds the token. The
  // hit-test and the descriptions below are compact twins of the app's own
  // (ui-context/element-picker `resolveTarget`, ui-context `describeElement` /
  // `preciseSelector`): this function is serialized and can import nothing.
  const PICK_NAME_MAX = 60;
  const PICK_SELECTOR_DEPTH = 6;

  type Rect = { x: number; y: number; width: number; height: number };
  type Target = { tag: string; role?: string; type?: string; name?: string };

  function containsPoint(el: Element, x: number, y: number): boolean {
    const rects = el.getClientRects();
    for (let i = 0; i < rects.length; i++) {
      const r = rects[i]!;
      if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom)
        return true;
    }
    return false;
  }

  // Empty `aria-hidden` layers (hit areas, backdrops) are never what is meant.
  function isDecoration(el: Element): boolean {
    return (
      el.getAttribute("aria-hidden") === "true" &&
      el.childElementCount === 0 &&
      (el.textContent ?? "").trim() === ""
    );
  }

  function deepestAt(
    el: Element,
    x: number,
    y: number,
    depth: number,
  ): { el: Element; depth: number } | null {
    // An svg glyph (and its internals) stands for the element hosting it.
    if (el instanceof win.SVGElement) return null;
    if (isDecoration(el)) return null;
    const style = win.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") return null;
    // `display: contents` has no box to point at: traversed, never picked.
    const boxless = style.display === "contents";
    if (!boxless && !containsPoint(el, x, y)) return null;
    let best = boxless ? null : { el, depth };
    for (const child of Array.from(el.children)) {
      const hit = deepestAt(child, x, y, depth + 1);
      if (hit && (!best || hit.depth >= best.depth)) best = hit;
    }
    return best;
  }

  // What is under the point — not what would take a click there: the
  // browser's hit test only seeds a descent that ignores pointer-events.
  function pickTargetAt(x: number, y: number): Element | null {
    const seed = doc.elementFromPoint(x, y);
    if (!seed || seed === doc.documentElement) return null;
    let start = seed;
    while (
      (isDecoration(start) || !containsPoint(start, x, y)) &&
      start.parentElement
    )
      start = start.parentElement;
    return deepestAt(start, x, y, 0)?.el ?? start;
  }

  function clip(text: string, max: number): string {
    const t = text.replace(/\s+/g, " ").trim();
    return t.length > max ? t.slice(0, max - 1) + "…" : t;
  }

  function ownText(el: Element): string {
    let text = "";
    for (const n of Array.from(el.childNodes))
      if (n.nodeType === 3) text += n.textContent ?? "";
    return text.trim();
  }

  function shownText(el: Element): string {
    const t = (el as HTMLElement).innerText ?? el.textContent ?? "";
    return t
      .split(/\n+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(" · ");
  }

  function describeTarget(el: Element): Target {
    const tag = el.tagName.toLowerCase();
    const name = clip(
      el.getAttribute("aria-label") ||
        el.getAttribute("title") ||
        el.getAttribute("placeholder") ||
        ownText(el) ||
        shownText(el) ||
        "",
      PICK_NAME_MAX,
    );
    const target: Target = { tag };
    const role = el.getAttribute("role");
    if (role) target.role = role.slice(0, 64);
    const type = tag === "input" ? el.getAttribute("type") : null;
    if (type) target.type = type.slice(0, 64);
    if (name) target.name = name;
    return target;
  }

  function selectorOf(el: Element): string {
    const segments: string[] = [];
    let cur: Element | null = el;
    while (
      cur &&
      cur !== doc.body &&
      cur !== doc.documentElement &&
      segments.length < PICK_SELECTOR_DEPTH
    ) {
      const tag = cur.tagName.toLowerCase();
      let segment = tag;
      if (cur.id) segment = tag + "#" + win.CSS.escape(cur.id);
      else {
        const parent: Element | null = cur.parentElement;
        const same = parent
          ? Array.from(parent.children).filter(
              (c) => c.tagName === cur!.tagName,
            )
          : [];
        if (same.length > 1)
          segment = tag + ":nth-of-type(" + String(same.indexOf(cur) + 1) + ")";
      }
      segments.unshift(segment);
      // An id is unique: the path above it adds nothing.
      if (cur.id) break;
      cur = cur.parentElement;
    }
    return segments.join(">").slice(0, 512);
  }

  function rectOf(el: Element): Rect {
    const r = el.getBoundingClientRect();
    return { x: r.left, y: r.top, width: r.width, height: r.height };
  }

  function startPick(mod: "meta" | "ctrl"): () => void {
    const modHeld = (e: MouseEvent | KeyboardEvent): boolean =>
      mod === "meta" ? e.metaKey : e.ctrlKey;
    let pointer: { x: number; y: number } | null = null;
    let passThrough = false;
    let shown: Element | null = null;
    let target: Target | null = null;
    let raf: number | null = null;

    const report = (): void => {
      raf = null;
      const el =
        pointer && !passThrough ? pickTargetAt(pointer.x, pointer.y) : null;
      if (!el) {
        shown = null;
        post({ event: "pickHover", hover: null });
        return;
      }
      if (el !== shown) {
        shown = el;
        target = describeTarget(el);
      }
      post({ event: "pickHover", hover: { rect: rectOf(el), target } });
    };
    const schedule = (): void => {
      if (raf === null) raf = win.requestAnimationFrame(report);
    };
    const onMove = (e: MouseEvent): void => {
      pointer = { x: e.clientX, y: e.clientY };
      passThrough = modHeld(e);
      schedule();
    };
    const onLeave = (): void => {
      pointer = null;
      schedule();
    };
    const onDown = (e: MouseEvent): void => {
      if (modHeld(e)) return;
      e.preventDefault();
      e.stopPropagation();
    };
    const onClick = (e: MouseEvent): void => {
      if (modHeld(e)) return;
      e.preventDefault();
      e.stopPropagation();
      const el = pickTargetAt(e.clientX, e.clientY);
      if (!el) return;
      post({
        event: "pickDone",
        target: describeTarget(el),
        selector: selectorOf(el),
        location: {
          pathname: win.location.pathname.slice(0, 2048),
          search: win.location.search.slice(0, 2048),
          hash: win.location.hash.slice(0, 2048),
        },
      });
    };
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        post({ event: "pickCancel" });
        return;
      }
      if (modHeld(e) !== passThrough) {
        passThrough = modHeld(e);
        schedule();
      }
    };
    const scroll = (): void => schedule();

    win.addEventListener("mousemove", onMove, true);
    doc.documentElement.addEventListener("mouseleave", onLeave);
    win.addEventListener("pointerdown", onDown, true);
    win.addEventListener("mousedown", onDown, true);
    win.addEventListener("click", onClick, true);
    win.addEventListener("keydown", onKey, true);
    win.addEventListener("keyup", onKey, true);
    win.addEventListener("scroll", scroll, true);
    return () => {
      win.removeEventListener("mousemove", onMove, true);
      doc.documentElement.removeEventListener("mouseleave", onLeave);
      win.removeEventListener("pointerdown", onDown, true);
      win.removeEventListener("mousedown", onDown, true);
      win.removeEventListener("click", onClick, true);
      win.removeEventListener("keydown", onKey, true);
      win.removeEventListener("keyup", onKey, true);
      win.removeEventListener("scroll", scroll, true);
      if (raf !== null) win.cancelAnimationFrame(raf);
    };
  }

  async function answer(req: Record<string, unknown>): Promise<unknown> {
    switch (req.op) {
      case "setVars":
        if (typeof req.vars !== "object" || req.vars === null)
          throw new Error("setVars: no vars");
        setVars(req.vars as Record<string, unknown>);
        return null;
      case "setScreenHeight":
        if (typeof req.px !== "number" || !(req.px >= 0))
          throw new Error("setScreenHeight: bad px");
        setScreenHeight(req.px);
        return null;
      case "dispatchResize":
        win.dispatchEvent(new Event("resize"));
        return null;
      case "settle":
        return settle();
      case "measure":
        return heights();
      case "watchHeight":
        stopWatch?.();
        stopWatch = watchHeight();
        return null;
      case "unwatchHeight":
        stopWatch?.();
        stopWatch = null;
        return null;
      case "captureScroll":
        return captureScroll();
      case "restoreScroll":
        if (!Array.isArray(req.scroll))
          throw new Error("restoreScroll: no scroll");
        stopRestore?.();
        stopRestore = restoreScroll(req.scroll as Place[]);
        return null;
      case "cancelRestore":
        stopRestore?.();
        stopRestore = null;
        return null;
      case "clearStorage":
        win.localStorage.clear();
        win.sessionStorage.clear();
        return null;
      case "startPick":
        if (req.mod !== "meta" && req.mod !== "ctrl")
          throw new Error("startPick: bad mod");
        stopPick?.();
        stopPick = startPick(req.mod);
        return null;
      case "stopPick":
        stopPick?.();
        stopPick = null;
        return null;
      default:
        throw new Error("unknown op " + String(req.op));
    }
  }

  function onRequest(event: MessageEvent): void {
    const req = event.data as Record<string, unknown> | null;
    if (typeof req !== "object" || req === null || typeof req.id !== "number")
      return;
    const id = req.id;
    answer(req).then(
      (value) => post({ id, ok: true, value }),
      (err: unknown) =>
        post({
          id,
          ok: false,
          error: String(err instanceof Error ? err.message : err).slice(
            0,
            2000,
          ),
        }),
    );
  }

  let lastActivity = -Infinity;
  function onActivity(): void {
    const now = performance.now();
    if (now - lastActivity < ACTIVITY_EVERY_MS) return;
    lastActivity = now;
    post({ event: "activity" });
  }

  win.addEventListener("message", (event: MessageEvent) => {
    // Only the frame's own parent connects, and only once per document.
    if (port !== null || event.source !== win.parent || event.source === win)
      return;
    const data = event.data as { protocol?: unknown; type?: unknown } | null;
    if (typeof data !== "object" || data === null) return;
    if (data.protocol !== protocol || data.type !== "connect") return;
    const handed = event.ports[0];
    if (!handed) return;
    port = handed;
    port.onmessage = onRequest;
    for (const type of ACTIVITY_INPUTS) {
      win.addEventListener(type, onActivity, { capture: true, passive: true });
    }
  });
}

/** The inline `<script>` that installs the agent in a content document. */
export function frameAgentScript(): string {
  return `<script>(${installFrameAgent.toString()})(window, ${JSON.stringify(FRAME_PROTOCOL)});</script>`;
}

/**
 * `html` with the frame agent as the first script of its `<head>` (or, with
 * no `<head>`, of the document), so it is listening before any of the
 * content's own scripts run.
 */
export function injectFrameAgent(html: string): string {
  const script = frameAgentScript();
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) {
    const at = head.index + head[0].length;
    return html.slice(0, at) + script + html.slice(at);
  }
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  const at = doctype ? doctype[0].length : 0;
  return html.slice(0, at) + script + html.slice(at);
}
