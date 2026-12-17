import { describe, expect, test } from "bun:test";
import { gmailThreadUrl, threadOfGmail } from "./thread-id";

describe("gmailThreadUrl", () => {
  test("opens the thread in the account the address names", () => {
    expect(
      gmailThreadUrl(threadOfGmail("1a2736a130c1ade0"), "me+x@gmail.com"),
    ).toBe(
      "https://mail.google.com/mail/u/?authuser=me%2Bx%40gmail.com#all/1a2736a130c1ade0",
    );
  });
});
