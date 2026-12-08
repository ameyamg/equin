import { expect, test } from "bun:test";
import { describePageView, type PageView } from "./page-view";

const base: PageView = {
  phone: false,
  mobileView: false,
  touch: false,
  mouse: true,
  width: 1440,
  height: 900,
};

test("a desktop window", () => {
  expect(describePageView(base)).toBe("a desktop browser (viewport 1440×900)");
});

test("a real phone", () => {
  expect(
    describePageView({
      ...base,
      phone: true,
      touch: true,
      mouse: false,
      width: 390,
      height: 844,
    }),
  ).toBe("a real phone (viewport 390×844)");
});

test("Mobile view on a desktop is not a real phone", () => {
  expect(
    describePageView({
      ...base,
      phone: true,
      mobileView: true,
      touch: true,
      width: 390,
      height: 844,
    }),
  ).toBe("a desktop browser in Mobile view (viewport 390×844)");
});

test("a tablet", () => {
  expect(
    describePageView({
      ...base,
      touch: true,
      mouse: false,
      width: 1024,
      height: 1366,
    }),
  ).toBe("a tablet (viewport 1024×1366)");
});
