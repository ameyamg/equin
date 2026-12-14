import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import {
  PluginProvider,
  type LoadedPlugin,
} from "@plugins/framework/plugins/web-sdk/core";
import { defineDispatchSlot } from "@plugins/primitives/plugins/slot-render/web";
import {
  _resetSentMissingRenderers,
  useReportMissingRenderer,
} from "../internal/use-report-missing-renderer";

const state = vi.hoisted(() => ({
  machine: true,
  calls: [] as { route: string; body: unknown }[],
}));

vi.mock("@plugins/infra/plugins/endpoints/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useMachineAvailability: () =>
    state.machine ? { available: true } : { available: false, message: "" },
  useFetchEndpoint:
    () =>
    (
      endpoint: { route: string },
      _params: unknown,
      opts: { body: unknown },
    ) => {
      state.calls.push({ route: endpoint.route, body: opts.body });
      return Promise.resolve();
    },
}));

// The fallback a transcript slot draws for a key nobody renders — and, when
// a matched renderer refuses its input, draws again from inside the match.
function Generic() {
  useReportMissingRenderer("tool", "conv-1");
  return <span>generic</span>;
}

const Tool = defineDispatchSlot<{ name: string }>({
  key: (p) => p.name,
  fallback: Generic,
  fallbackIs: "stand-in",
});

const plugins = [
  {
    id: "tools",
    description: "tools",
    slots: { tool: Tool },
    contributions: [Tool({ match: "Bash", component: Generic })],
  },
] as unknown as LoadedPlugin[];

const BASH_ENTRY = {
  list: "tools.tool",
  plugin: "tools",
  fact: { match: "Bash", component: { $code: true } },
};

/**
 * `late`: the page's catalog also lists a renderer of a plugin that has not
 * registered yet — the deferred tier still loading an app's tool card.
 */
function mount(names: string[], opts: { late?: boolean } = {}) {
  const entries = opts.late
    ? [
        BASH_ENTRY,
        {
          list: "tools.tool",
          plugin: "deferred-app",
          fact: { match: "generate_image", component: { $code: true } },
        },
      ]
    : [BASH_ENTRY];
  return render(
    <PluginProvider
      plugins={plugins}
      catalog={{ lists: [], entries, companionProviders: {} }}
    >
      {names.map((name, i) => (
        <Tool.Dispatch key={i} name={name} />
      ))}
    </PluginProvider>,
  );
}

beforeEach(() => {
  state.machine = true;
  state.calls = [];
  _resetSentMissingRenderers();
});
afterEach(cleanup);

describe("useReportMissingRenderer", () => {
  it("sends a fallen-back key once per page", () => {
    mount(["generate_image", "generate_image", "Other"]);
    expect(state.calls).toEqual([
      {
        route: "POST /api/missing-renderers",
        body: { kind: "tool", key: "generate_image", conversationId: "conv-1" },
      },
      {
        route: "POST /api/missing-renderers",
        body: { kind: "tool", key: "Other", conversationId: "conv-1" },
      },
    ]);
  });

  it("sends nothing for a matched dispatch drawing the generic view", () => {
    mount(["Bash"]);
    expect(state.calls).toEqual([]);
  });

  it("sends nothing while a renderer the page lists has not registered yet", () => {
    // A transcript opened before the deferred tier brought the app's tool
    // card in (conv-1797267406-tqq49k's flashcards_read_deck): no verdict.
    mount(["generate_image", "Other"], { late: true });
    expect(state.calls).toEqual([]);
  });

  it("sends nothing without a machine", () => {
    state.machine = false;
    mount(["generate_image"]);
    expect(state.calls).toEqual([]);
  });
});
