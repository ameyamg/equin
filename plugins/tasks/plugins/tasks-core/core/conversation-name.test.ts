import { describe, expect, it } from "bun:test";
import { serializeUiContext } from "@plugins/primitives/plugins/ui-context/core";
import { conversationName, readableTitle } from "./conversation-name";

describe("readableTitle and picked elements", () => {
  const pick = serializeUiContext(
    { url: "http://x/", element: "h2 — Make a wish", selector: "h2" },
    "picked",
  );
  it("reads a picked element as its label, never its markup", () => {
    expect(readableTitle(pick)).toBe("Make a wish");
    expect(readableTitle(`${pick}why is this here?`)).toBe(
      "Make a wish why is this here?",
    );
  });
  it("is idempotent, so a stored title reads back unchanged", () => {
    const once = readableTitle(`${pick} fix it`);
    expect(readableTitle(once)).toBe(once);
  });
});

describe("conversationName", () => {
  it("is the conversation's own title", () => {
    expect(conversationName({ title: " Fix login ", taskTitle: "Task" })).toBe(
      "Fix login",
    );
  });
  it("falls back to the task's title, then Untitled", () => {
    expect(conversationName({ title: null, taskTitle: "Task" })).toBe("Task");
    expect(conversationName({ title: "  ", taskTitle: "" })).toBe("Untitled");
  });
});

const IMAGE = "![](/api/attachments/1c7c5a32-21c3-45c1-b6fe-da03d9de0233)";
const FILE =
  "[report.pdf](/api/attachments/0f3c14a0-0462-4567-8561-0942fd38d841)";

describe("readableTitle", () => {
  it("names an image-only prompt Image, never its markdown", () => {
    expect(readableTitle(IMAGE)).toBe("Image");
    expect(readableTitle(`${IMAGE}${IMAGE}`)).toBe("Image");
  });
  it("drops an image before the words", () => {
    expect(readableTitle(`${IMAGE} Text field`)).toBe("Text field");
  });
  it("takes the first line with words, past a line of images", () => {
    expect(readableTitle(`${IMAGE}\nThe toast is cut\nmore`)).toBe(
      "The toast is cut",
    );
  });
  it("reads a file as its name", () => {
    expect(readableTitle(`See ${FILE}`)).toBe("See report.pdf");
  });
  it("keeps a link that is not an attachment", () => {
    expect(readableTitle("[docs](https://x.dev)")).toBe(
      "[docs](https://x.dev)",
    );
  });
  it("is empty for blank text", () => {
    expect(readableTitle(" \n ")).toBe("");
  });
});

describe("conversationName with a prompt-made title", () => {
  it("names a conversation started with an image readably", () => {
    expect(conversationName({ title: IMAGE, taskTitle: IMAGE })).toBe("Image");
    expect(
      conversationName({ title: `${IMAGE} Fix it`, taskTitle: "Task" }),
    ).toBe("Fix it");
  });
});
