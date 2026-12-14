import { expect, test } from "bun:test";
import {
  readDocumentColorScheme,
  withColorSchemeFlag,
} from "./document-scheme";

test("reads light or dark, nothing else", () => {
  expect(readDocumentColorScheme("?color-scheme=light")).toBe("light");
  expect(readDocumentColorScheme("embed=1&color-scheme=dark")).toBe("dark");
  expect(readDocumentColorScheme("?color-scheme=system")).toBeUndefined();
  expect(readDocumentColorScheme("")).toBeUndefined();
});

test("adds or overwrites the flag, keeping the URL's form", () => {
  expect(withColorSchemeFlag("/jukebox", "light")).toBe(
    "/jukebox?color-scheme=light",
  );
  expect(withColorSchemeFlag("/a?embed=1#x", "dark")).toBe(
    "/a?embed=1&color-scheme=dark#x",
  );
  expect(withColorSchemeFlag("/a?color-scheme=dark", "light")).toBe(
    "/a?color-scheme=light",
  );
  expect(withColorSchemeFlag("http://wt.localhost:1/a", "light")).toBe(
    "http://wt.localhost:1/a?color-scheme=light",
  );
});
