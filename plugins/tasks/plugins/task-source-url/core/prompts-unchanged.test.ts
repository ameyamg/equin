import { expect, test } from "bun:test";
import { fillPrompt } from "@plugins/config_v2/plugins/prompts/core";
import { sourcePagePromptsConfig } from "./prompts";

test("the source page section names the page the user was on", () => {
  const c = sourcePagePromptsConfig;
  expect<unknown>(
    fillPrompt(c, c.defaults, "sourcePage", {
      url: "http://equin.localhost/x",
    }),
  ).toBe("The user was on http://equin.localhost/x when filing this task.");
});

test("the source page section says how the page was drawn", () => {
  const c = sourcePagePromptsConfig;
  expect<unknown>(
    fillPrompt(c, c.defaults, "sourceView", {
      view: "a real phone (viewport 390×844)",
    }),
  ).toBe("Filed from a real phone (viewport 390×844).");
});
