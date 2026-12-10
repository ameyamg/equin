import { afterEach, describe, expect, it, vi } from "vitest";
import type { ModelAccess } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

type AccessRead =
  { status: "loading" } | { status: "ready"; data: ModelAccess };

const state = vi.hoisted(() => ({
  read: { status: "loading" } as AccessRead,
}));
vi.mock(
  "@plugins/apps/plugins/image-studio/plugins/canvas/web",
  async (importOriginal) => ({
    ...(await importOriginal<object>()),
    useModelAccess: () => state.read,
  }),
);
// The bar itself (its disabled field, its model menu) is driven in the
// image-studio-in-demo e2e; here, which of the dock's forms is drawn.
vi.mock("../components/prompt-bar", () => ({
  PromptBar: ({ access }: { access: ModelAccess }) => (
    <div data-testid="prompt-bar">
      {access.generation.available ? "can send" : access.generation.message}
    </div>
  ),
}));
vi.mock("@plugins/primitives/plugins/pane/web", async (importOriginal) => ({
  ...(await importOriginal<object>()),
  useOpenPane: () => ({ link: () => ({}) }),
}));

import { cleanup, render, screen } from "@testing-library/react";
import type { ImageProviderEntry } from "@plugins/media/plugins/image-gen/plugins/providers/core";
import { GalleryDock } from "../components/gallery-dock";

afterEach(() => {
  cleanup();
  state.read = { status: "loading" };
});

const NOTHING_CONNECTED: ModelAccess = {
  catalog: { providers: [] },
  providers: [
    {
      entry: {
        id: "google",
        label: "Google · Gemini API",
        maker: null,
        authProviderId: "gemini",
        models: [],
      } as unknown as ImageProviderEntry,
      access: "not-connected",
    },
  ],
  offered: [],
  anyConnected: false,
  defaultModel: null,
  generation: { available: true },
};

const UNAVAILABLE =
  "Generating images isn't available in this version of the app.";

/**
 * The gallery's dock is the one place generation access shows: the images
 * never wait on it. (Connected — the prompt bar — is covered by the prompt
 * bar's own tests and the e2e.)
 */
describe("GalleryDock", () => {
  it("draws the prompt bar, saying why, where the Studio cannot generate (a host without the computer)", () => {
    state.read = {
      status: "ready",
      data: {
        ...NOTHING_CONNECTED,
        providers: NOTHING_CONNECTED.providers.map((p) => ({
          ...p,
          access: "listed" as const,
        })),
        generation: { available: false, message: UNAVAILABLE },
      },
    };
    render(<GalleryDock />);
    expect(screen.getByTestId("prompt-bar").textContent).toBe(UNAVAILABLE);
    expect(screen.queryByRole("button", { name: /^Connect/ })).toBeNull();
  });

  it("draws the prompt bar once a model is connected", () => {
    state.read = {
      status: "ready",
      data: { ...NOTHING_CONNECTED, anyConnected: true },
    };
    render(<GalleryDock />);
    expect(screen.getByTestId("prompt-bar").textContent).toBe("can send");
  });

  it("links each account-backed provider while nothing is connected", () => {
    state.read = { status: "ready", data: NOTHING_CONNECTED };
    render(<GalleryDock />);
    expect(
      screen.getByText("Connect an image model to make new images."),
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: "Connect Google · Gemini API" }),
    ).toBeTruthy();
    expect(screen.queryByTestId("prompt-bar")).toBeNull();
  });
});
