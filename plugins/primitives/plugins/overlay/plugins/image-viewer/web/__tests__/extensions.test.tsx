import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cleanup,
  fireEvent,
  render as renderBare,
  screen,
} from "@testing-library/react";
import type { ReactElement } from "react";
import {
  testTransport,
  transportWrapper,
} from "@plugins/primitives/plugins/networking/web/testing";
import { symbol } from "@plugins/ui/plugins/icons/core";
import {
  ImageGallery,
  ViewerDetailsRow,
  ViewerDetailsSection,
  ViewerThumbnail,
  useImageViewerTrigger,
  type ViewerExtensions,
} from "../index";

afterEach(() => {
  cleanup();
  localStorage.clear();
});

const render = (ui: ReactElement) =>
  renderBare(ui, { wrapper: transportWrapper(testTransport()) });

Object.defineProperty(HTMLImageElement.prototype, "decode", {
  configurable: true,
  writable: true,
  value: () => new Promise<void>(() => {}),
});

const src = (name: string) => `data:image/png;base64,${btoa(name)}`;

function Gallery({
  names,
  extensions,
}: {
  names: readonly string[];
  extensions?: ViewerExtensions;
}) {
  return (
    <ImageGallery extensions={extensions}>
      {names.map((name) => (
        <ViewerThumbnail key={name} image={{ src: src(name), name }} />
      ))}
    </ImageGallery>
  );
}

const open = (name: string) =>
  fireEvent.click(screen.getByRole("button", { name: `View image ${name}` }));
const viewer = () => screen.getByRole("dialog");
const press = (key: string, target: Element = viewer()) =>
  fireEvent.keyDown(target, { key });
const panel = () => screen.queryByRole("complementary", { name: "Info" });

function withExtensions(run = vi.fn()): ViewerExtensions {
  return {
    actions: ({ image }) => [
      {
        id: "iterate",
        label: `Iterate on ${image.name}`,
        icon: symbol("forum"),
        emphasis: "primary",
        shortcut: "e",
        run,
      },
    ],
    details: {
      label: "Info",
      render: ({ image, index }) => (
        <ViewerDetailsSection title="Settings">
          <ViewerDetailsRow label="Name">{image.name}</ViewerDetailsRow>
          <ViewerDetailsRow label="Index">{index}</ViewerDetailsRow>
          <input aria-label="Note" />
          <button type="button">Panel button</button>
        </ViewerDetailsSection>
      ),
    },
  };
}

describe("viewer extensions", () => {
  it("hands the caller's own key back with the image (a thumbnail and a trigger alike)", () => {
    const run = vi.fn();
    function Trigger() {
      const trigger = useImageViewerTrigger<HTMLImageElement>({
        src: src("t"),
        key: "row-t",
        name: "t",
      });
      return <img src={src("t")} alt="t" {...trigger} />;
    }
    render(
      <ImageGallery extensions={withExtensions(run)}>
        <ViewerThumbnail image={{ src: src("a"), key: "row-a", name: "a" }} />
        <Trigger />
      </ImageGallery>,
    );
    open("a");
    fireEvent.click(screen.getByRole("button", { name: "Iterate on a" }));
    expect(run.mock.calls[0]?.[0]).toMatchObject({ image: { key: "row-a" } });
    press("ArrowRight");
    fireEvent.click(screen.getByRole("button", { name: "Iterate on t" }));
    expect(run.mock.calls[1]?.[0]).toMatchObject({ image: { key: "row-t" } });
  });

  it("draws the caller's actions for the image on screen and runs them with it", () => {
    const run = vi.fn();
    render(<Gallery names={["a", "b"]} extensions={withExtensions(run)} />);
    open("b");
    fireEvent.click(screen.getByRole("button", { name: "Iterate on b" }));
    expect(run).toHaveBeenCalledTimes(1);
    expect(run.mock.calls[0]?.[0]).toMatchObject({
      image: { name: "b" },
      index: 1,
    });
    press("ArrowLeft");
    expect(screen.getByRole("button", { name: "Iterate on a" })).toBeTruthy();
  });

  it("runs an action from its shortcut, but not while a field in the panel has the keys", () => {
    const run = vi.fn();
    render(<Gallery names={["a"]} extensions={withExtensions(run)} />);
    open("a");
    press("e");
    expect(run).toHaveBeenCalledTimes(1);
    press("e", screen.getByRole("textbox", { name: "Note" }));
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("shows the details panel for the image on screen, toggled by Info and I", () => {
    render(<Gallery names={["a", "b"]} extensions={withExtensions()} />);
    open("a");
    expect(panel()?.textContent).toContain("Settings");
    expect(panel()?.textContent).toContain("a");
    press("ArrowRight");
    expect(panel()?.textContent).toContain("b");
    press("i");
    expect(panel()).toBeNull();
    const toggle = screen.getByRole("button", { name: "Info" });
    expect(toggle.getAttribute("aria-pressed")).toBe("false");
    fireEvent.click(toggle);
    expect(panel()).not.toBeNull();
  });

  it("keeps the viewer's keys out of the panel", () => {
    render(<Gallery names={["a", "b"]} extensions={withExtensions()} />);
    open("a");
    const inside = screen.getByRole("button", { name: "Panel button" });
    press("ArrowRight", inside);
    expect(viewer().getAttribute("aria-label")).toBe("Image viewer: a");
    press("g", inside);
    expect(
      screen
        .getByRole("button", { name: "Grid of every image" })
        .getAttribute("aria-pressed"),
    ).toBe("false");
  });

  it("starts the panel closed over the image on a narrow window, and never saves that", () => {
    const wide = window.innerWidth;
    Object.defineProperty(window, "innerWidth", {
      configurable: true,
      value: 500,
    });
    try {
      render(<Gallery names={["a"]} extensions={withExtensions()} />);
      open("a");
      expect(panel()).toBeNull();
      press("i");
      expect(panel()).not.toBeNull();
    } finally {
      Object.defineProperty(window, "innerWidth", {
        configurable: true,
        value: wide,
      });
    }
  });

  it("leaves the plain viewer unchanged without extensions", () => {
    render(<Gallery names={["a"]} />);
    open("a");
    expect(panel()).toBeNull();
    expect(screen.queryByRole("button", { name: "Info" })).toBeNull();
    press("i"); // no panel to toggle: nothing happens, nothing throws
    expect(panel()).toBeNull();
  });

  it("runs a shortcut through its button: no second run while one is pending", async () => {
    let finish = () => {};
    const run = vi.fn(() => new Promise<void>((resolve) => (finish = resolve)));
    render(<Gallery names={["a"]} extensions={withExtensions(run)} />);
    open("a");
    press("e");
    press("e");
    expect(run).toHaveBeenCalledTimes(1);
    finish();
  });

  it("refuses an action shortcut the viewer already answers", () => {
    const bad: ViewerExtensions = {
      actions: () => [
        {
          id: "grid",
          label: "Grid",
          icon: symbol("forum"),
          shortcut: "g",
          run: () => {},
        },
      ],
    };
    vi.spyOn(console, "error").mockImplementation(() => {});
    render(<Gallery names={["a"]} extensions={bad} />);
    expect(() => open("a")).toThrow(/Grid of every image/);
  });
});
