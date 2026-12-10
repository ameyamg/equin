import { afterEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  audience: "user" as "user" | "developer",
}));
vi.mock("@plugins/audience/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useAudience: () => ({
    status: "ready",
    data: state.audience,
    refetch: () => Promise.resolve(),
  }),
}));
vi.mock("@plugins/primitives/plugins/pane/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOpenPane: () => ({ link: () => ({}) }),
}));

import { cleanup, render, screen } from "@testing-library/react";
import type { ImageProviderEntry } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { ConnectScreen } from "../components/connect-screen";
import type { ModelAccess } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

afterEach(() => {
  cleanup();
  state.audience = "user";
});

function provider(
  id: string,
  label: string,
  authProviderId: string | null,
): ImageProviderEntry {
  return {
    id,
    label,
    maker: null,
    authProviderId,
    models: [],
  } as unknown as ImageProviderEntry;
}

const ACCESS: ModelAccess = {
  catalog: { providers: [] },
  providers: [
    {
      entry: provider("runware", "Runware", "runware"),
      access: "not-connected",
    },
    {
      entry: provider("google", "Google · Gemini API", "gemini"),
      access: "not-connected",
    },
  ],
  offered: [],
  anyConnected: false,
  defaultModel: null,
  generation: { available: true },
};

/**
 * No image model is connected: each account-backed provider of the catalog
 * is a Connect button (to its Accounts row). No test model is offered, to a
 * developer either.
 */
describe("ConnectScreen", () => {
  it("links every account-backed provider, and offers no test model", () => {
    state.audience = "developer";
    render(<ConnectScreen access={ACCESS} />);
    expect(
      screen.getByRole("button", { name: "Connect Runware" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Connect Google · Gemini API" }),
    ).toBeTruthy();
    expect(screen.queryByRole("button", { name: /test model/i })).toBeNull();
  });
});
