import { describe, expect, it } from "vitest";
import { defineApp } from "@plugins/primitives/plugins/pane/core";
import { symbol } from "@plugins/ui/plugins/icons/core";
import type { ContentPath } from "@plugins/infra/plugins/endpoints/core";
import { unionApps, type RegisteredAppFamily } from "../internal/app-families";

const host = defineApp({
  id: "games",
  name: "Games",
  basePath: "/games",
  icon: symbol("apps"),
  listed: false,
});
const page = { item: "game-x" } as unknown as ContentPath;
const Layout = () => null;

function family(
  contentPage?: (key: string) => ContentPath,
): RegisteredAppFamily {
  return {
    _pluginId: "test",
    id: "game",
    host,
    component: Layout,
    ...(contentPage && { contentPage }),
  } as unknown as RegisteredAppFamily;
}

const read = [
  {
    family: "game",
    members: [
      {
        key: "x",
        name: "X",
        icon: symbol("apps"),
        opensContent: true as const,
      },
      { key: "y", name: "Y", icon: symbol("apps") },
    ],
  },
];

describe("an app family's member that opens content", () => {
  it("carries its family's content page; a tab member carries none", () => {
    const keys: string[] = [];
    const apps = unionApps(
      [],
      [
        family((key) => {
          keys.push(key);
          return page;
        }),
      ],
      read,
    );
    expect(apps.map((a) => [a.id, a.opensContent])).toEqual([
      ["game.x", page],
      ["game.y", undefined],
    ]);
    expect(keys).toEqual(["x"]);
  });

  it("throws when its family declares no content page", () => {
    expect(() => unionApps([], [family()], read)).toThrow(/contentPage/);
  });
});
