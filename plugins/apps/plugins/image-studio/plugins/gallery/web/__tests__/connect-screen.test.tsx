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
import type { ModelAccess } from "../internal/model-access";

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
    authProviderId,
    models: [],
  } as unknown as ImageProviderEntry;
}

const ACCESS: ModelAccess = {
  providers: [
    {
      entry: provider("runware", "Runware", "runware"),
      access: "not-connected",
    },
    {
      entry: provider("google", "Google (Gemini API)", "gemini"),
      access: "not-connected",
    },
    { entry: provider("fake", "Test pattern", null), access: "test" },
  ],
  developer: false,
  offered: [],
  anyConnected: false,
  defaultModel: null,
};

/**
 * No real image model is connected: each account-backed provider of the
 * catalog is a Connect button (to its Accounts row); the free test model is
 * a developer's only.
 */
describe("ConnectScreen", () => {
  it("links every account-backed provider, and hides the test model from a user", () => {
    render(<ConnectScreen access={ACCESS} onUseTestModel={() => {}} />);
    expect(
      screen.getByRole("button", { name: "Connect Runware" }),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Connect Google (Gemini API)" }),
    ).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Connect Test pattern" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Use the test model" }),
    ).toBeNull();
  });

  it("offers the test model to a developer", () => {
    state.audience = "developer";
    render(<ConnectScreen access={ACCESS} onUseTestModel={() => {}} />);
    expect(
      screen.getByRole("button", { name: "Use the test model" }),
    ).toBeTruthy();
  });
});
