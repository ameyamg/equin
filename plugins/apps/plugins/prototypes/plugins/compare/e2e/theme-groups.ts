// Which token groups the compared view reads, and which of them the app's
// theme leaves at their schema defaults.
//
// A value no mapping entry measured is never off, so a group the view draws
// with and the theme never set passed silently: a Jukebox run missed the
// chart colour entirely — the chart was drawn in the schema's default
// `--chart-1`, and no failing row pointed at it. The run now reads, in the
// app's document, every token var the visible elements of the app's theme
// scope read (their matched rules and style attributes), groups them by the
// token group declaring each var (`defineTokenGroup`, read statically —
// value-source's owners), and asks the theme painter which tokens the
// scope's theme names: theme-engine stamps each group's `<style>` with the
// theme's id and the group's tokens it sets (`THEME_ID_ATTR`,
// `THEME_SET_TOKENS_ATTR`). A group read here that the theme sets nothing
// of paints its schema defaults: each is listed, and gated under
// --fail-on-metrics until the theme sets it or the mapping declares the
// defaults right (`themeDefaults`, with why).

import type { Frame } from "playwright";
import {
  THEME_ID_ATTR,
  THEME_SET_TOKENS_ATTR,
  THEME_STYLE_ID_PREFIXES,
  themeStyleId,
} from "@plugins/ui/plugins/theme-engine/core";
import { tokenVarName } from "@plugins/ui/plugins/theme-engine/plugins/token-var-name/core";
import type { TokenOwner } from "./value-source";

/** One token group as the view reads it. */
export interface GroupReading {
  group: string;
  /** The declaring file, repo-relative. */
  file: string;
  /** Visible elements of the app's scope reading one of its vars. */
  readBy: number;
  /** A few of them, for a reader. */
  samples: string[];
  /** The group's vars read here. */
  varsRead: string[];
  /** The vars read here that the theme does not set (all of them when it sets none). */
  unsetRead: string[];
  /** How many of the group's tokens the theme names. */
  setCount: number;
}

export interface ThemeGroups {
  /** The app's theme scope token (`app:jukebox`); null = no app boundary found. */
  scope: string | null;
  /** The theme painting it; null = unknown (no stamped block). */
  themeId: string | null;
  /** The app paints no theme of its own: it wears the desktop's. */
  desktopTheme: boolean;
  groups: GroupReading[];
}

type InPageGroup = {
  group: string;
  readBy: number;
  samples: string[];
  varsRead: string[];
};

/**
 * Runs IN the app's frame: the app scope's boundary, the theme stamps of each
 * group's painted block, and per group the visible in-scope elements reading
 * one of its vars.
 */
function themeGroupsInPage(arg: {
  root: string | null;
  /** var → group, for every token var the checkout declares. */
  owners: Record<string, string>;
  groupIds: string[];
  themeIdAttr: string;
  setAttr: string;
  /** Style ids of the painted theme blocks start with these: their rules declare tokens, never read them for a paint. */
  stylePrefixes: string[];
  /** themeStyleId's spellings with `{group}` / `{scope}` placeholders: a group's block on the app scope, and on `:root`. */
  scopeStyleId: string;
  rootStyleId: string;
}): {
  scope: string | null;
  stamps: Record<
    string,
    {
      found: boolean;
      themeId: string | null;
      tokens: string | null;
      onScope: boolean;
    }
  >;
  groups: InPageGroup[];
} {
  const rootEl = arg.root === null ? null : document.querySelector(arg.root);
  const within: ParentNode = rootEl ?? document;
  const visible = (el: Element): boolean =>
    el.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  // The app's boundary: the counterpart's own, or the largest app scope in
  // the frame (its tab container).
  const candidates = [
    ...(rootEl?.closest('[data-theme-scope^="app:"]')
      ? [rootEl.closest('[data-theme-scope^="app:"]') as Element]
      : []),
    ...within.querySelectorAll('[data-theme-scope^="app:"]'),
  ].filter(visible);
  const area = (e: Element): number => {
    const r = e.getBoundingClientRect();
    return r.width * r.height;
  };
  const scopeEl = candidates.sort((a, b) => area(b) - area(a))[0] ?? null;
  const scope = scopeEl?.getAttribute("data-theme-scope") ?? null;

  const stamps: Record<
    string,
    {
      found: boolean;
      themeId: string | null;
      tokens: string | null;
      onScope: boolean;
    }
  > = {};
  for (const g of arg.groupIds) {
    const own =
      scope === null
        ? null
        : document.getElementById(
            arg.scopeStyleId.replace("{scope}", scope).replace("{group}", g),
          );
    const el =
      own ?? document.getElementById(arg.rootStyleId.replace("{group}", g));
    stamps[g] = {
      found: el !== null,
      themeId: el?.getAttribute(arg.themeIdAttr) ?? null,
      tokens: el?.getAttribute(arg.setAttr) ?? null,
      onScope: own !== null,
    };
  }
  if (scopeEl === null) return { scope, stamps, groups: [] };

  // An element counts for the app's theme when its nearest theme scope is
  // the app's own, or a sub-theme inside it (a sub-theme sets a few tokens
  // over the app's); a fixed theme's region (the chrome) is another theme.
  const inScope = new Map<Element, boolean>();
  const counts = (el: Element): boolean => {
    let hit = inScope.get(el);
    if (hit !== undefined) return hit;
    const nearest = el.closest("[data-theme-scope]");
    hit =
      nearest !== null &&
      (nearest === scopeEl ||
        ((nearest.getAttribute("data-theme-scope") ?? "").startsWith("sub:") &&
          scopeEl.contains(nearest))) &&
      (rootEl === null || rootEl.contains(el)) &&
      visible(el);
    inScope.set(el, hit);
    return hit;
  };
  const byGroup = new Map<
    string,
    { els: Set<Element>; samples: string[]; vars: Set<string> }
  >();
  const describe = (el: Element): string =>
    `${el.tagName.toLowerCase()}${[...el.classList]
      .slice(0, 2)
      .map((c) => `.${c}`)
      .join("")}`;
  const read = (el: Element, vars: readonly string[]): void => {
    for (const v of vars) {
      const g = arg.owners[v];
      if (g === undefined) continue;
      let e = byGroup.get(g);
      if (!e)
        byGroup.set(g, (e = { els: new Set(), samples: [], vars: new Set() }));
      e.vars.add(v);
      if (!e.els.has(el)) {
        e.els.add(el);
        const d = describe(el);
        if (e.samples.length < 3 && !e.samples.includes(d)) e.samples.push(d);
      }
    }
  };
  /** The vars a declaration block READS for a paint: custom-property declarations only declare. */
  const varsReadIn = (cssText: string): string[] => {
    const out: string[] = [];
    let depth = 0;
    let cur = "";
    const decls: string[] = [];
    for (const ch of cssText) {
      if (ch === "(") depth++;
      else if (ch === ")") depth--;
      if (ch === ";" && depth === 0) {
        decls.push(cur);
        cur = "";
      } else cur += ch;
    }
    decls.push(cur);
    for (const d of decls) {
      const colon = d.indexOf(":");
      if (colon < 0) continue;
      if (d.slice(0, colon).trim().startsWith("--")) continue;
      for (const m of d.slice(colon + 1).matchAll(/var\(\s*(--[\w-]+)/g)) {
        out.push(m[1] as string);
      }
    }
    return out;
  };
  const visit = (rules: CSSRuleList): void => {
    for (const rule of rules) {
      if (rule instanceof CSSStyleRule) {
        const vars = varsReadIn(rule.style.cssText).filter(
          (v) => arg.owners[v] !== undefined,
        );
        if (vars.length > 0) {
          let matched: NodeListOf<Element> | null = null;
          try {
            matched = document.querySelectorAll(rule.selectorText);
          } catch (err) {
            // A selector querySelectorAll cannot take (a pseudo-element's)
            // matches no element of the page.
            if (!(err instanceof DOMException && err.name === "SyntaxError"))
              throw err;
          }
          for (const el of matched ?? []) if (counts(el)) read(el, vars);
        }
      }
      if ("cssRules" in rule && rule.cssRules instanceof CSSRuleList) {
        visit(rule.cssRules);
      }
    }
  };
  for (const sheet of document.styleSheets) {
    const id =
      sheet.ownerNode instanceof Element ? (sheet.ownerNode.id ?? "") : "";
    if (arg.stylePrefixes.some((p) => id.startsWith(p))) continue;
    let rules: CSSRuleList;
    try {
      rules = sheet.cssRules;
    } catch (err) {
      // A cross-origin sheet (a web font's CSS) refuses its rules; it sets
      // no app token reads.
      if (!(err instanceof DOMException && err.name === "SecurityError"))
        throw err;
      continue;
    }
    visit(rules);
  }
  // Style attributes and svg paint attributes (a chart's `fill="var(--chart-1)"`).
  for (const el of scopeEl.querySelectorAll(
    "[style*='var('], [fill*='var('], [stroke*='var('], [stop-color*='var(']",
  )) {
    if (!counts(el)) continue;
    const text = [
      el.getAttribute("style") ?? "",
      ...["fill", "stroke", "stop-color"].map(
        (a) => `${a}: ${el.getAttribute(a) ?? ""}`,
      ),
    ].join(";");
    read(el, varsReadIn(text));
  }
  return {
    scope,
    stamps,
    groups: [...byGroup].map(([group, e]) => ({
      group,
      readBy: e.els.size,
      samples: e.samples,
      varsRead: [...e.vars].sort(),
    })),
  };
}

/**
 * The token groups the app's visible elements read, in its theme scope, and
 * which of their vars the scope's theme sets. Throws when the painter stamped
 * no block (a theme-engine older than the stamps, or none painted): a report
 * that guessed would pass the very groups it is for.
 */
export async function readThemeGroups(
  frame: Frame,
  root: string | null,
  owners: ReadonlyMap<string, TokenOwner>,
): Promise<ThemeGroups> {
  const groupIds = [...new Set([...owners.values()].map((o) => o.group))];
  const res = await frame.evaluate(themeGroupsInPage, {
    root,
    owners: Object.fromEntries([...owners].map(([v, o]) => [v, o.group])),
    groupIds,
    themeIdAttr: THEME_ID_ATTR,
    setAttr: THEME_SET_TOKENS_ATTR,
    stylePrefixes: [...THEME_STYLE_ID_PREFIXES],
    scopeStyleId: themeStyleId("{group}", "{scope}"),
    rootStyleId: themeStyleId("{group}"),
  });
  const fileOf = new Map([...owners.values()].map((o) => [o.group, o.file]));
  const groups: GroupReading[] = res.groups.map((g) => {
    const stamp = res.stamps[g.group];
    if (stamp?.found !== true) {
      // No block at all: the page paints no theme for this group, so every
      // var of it reads its fallback — nothing set.
      return {
        group: g.group,
        file: fileOf.get(g.group) ?? "?",
        readBy: g.readBy,
        samples: g.samples,
        varsRead: g.varsRead,
        unsetRead: g.varsRead,
        setCount: 0,
      };
    }
    if (stamp.tokens === null) {
      throw new Error(
        `theme groups: no painted block for group "${g.group}" carries ${THEME_SET_TOKENS_ATTR} — the theme painter (theme-engine) did not stamp which tokens the theme sets`,
      );
    }
    const set = new Set<string>(
      stamp.tokens
        .split(" ")
        .filter((t) => t !== "")
        .map((t) => tokenVarName(t)),
    );
    return {
      group: g.group,
      file: fileOf.get(g.group) ?? "?",
      readBy: g.readBy,
      samples: g.samples,
      varsRead: g.varsRead,
      unsetRead: g.varsRead.filter((v) => !set.has(v)),
      setCount: set.size,
    };
  });
  const anyStamp = Object.values(res.stamps).find((s) => s.themeId !== null);
  return {
    scope: res.scope,
    themeId: anyStamp?.themeId ?? null,
    // Only said of an app whose boundary was found: with none, no scope's
    // blocks could be looked up at all.
    desktopTheme:
      res.scope !== null && !Object.values(res.stamps).some((s) => s.onScope),
    groups: groups.sort((a, b) => b.readBy - a.readBy),
  };
}

/** The groups the view reads that the theme sets nothing of, less those the mapping declares right at their defaults. */
export function groupsAtDefaults(
  t: ThemeGroups,
  declared: ReadonlySet<string>,
): GroupReading[] {
  return t.groups.filter((g) => g.setCount === 0 && !declared.has(g.group));
}

/** The transcript block. */
export function themeGroupsText(
  t: ThemeGroups,
  declared: ReadonlyMap<string, string>,
): string {
  const out = [
    `theme groups (app scope ${t.scope ?? "not found"}, theme ${t.themeId ?? "?"}${
      t.desktopTheme
        ? " — the DESKTOP's: the app paints no theme of its own"
        : ""
    }): ${t.groups.length} token groups read by this view`,
  ];
  const w = Math.max(5, ...t.groups.map((g) => g.group.length));
  for (const g of t.groups) {
    const where = `read by ${g.readBy} (${g.samples.join(", ")})`;
    if (g.setCount === 0) {
      const note = declared.get(g.group);
      out.push(
        note === undefined
          ? `  AT DEFAULTS  ${g.group.padEnd(w)}  ${where} — the theme sets none of it (${g.varsRead.slice(0, 5).join(", ")}${g.varsRead.length > 5 ? " …" : ""}): measure the mock's values and set them in the theme (${g.file}), or declare the defaults right in themeDefaults`
          : `  defaults, declared  ${g.group.padEnd(w)}  ${where} — ${note}`,
      );
    } else if (g.unsetRead.length > 0) {
      out.push(
        `  partly set   ${g.group.padEnd(w)}  ${where} — the theme sets ${g.setCount} of its tokens; read here at their defaults: ${g.unsetRead.slice(0, 6).join(", ")}${g.unsetRead.length > 6 ? ` +${g.unsetRead.length - 6} more` : ""}`,
      );
    } else {
      out.push(`  set          ${g.group.padEnd(w)}  ${where}`);
    }
  }
  return out.join("\n");
}
