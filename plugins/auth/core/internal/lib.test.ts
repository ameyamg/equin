import { test, expect } from "bun:test";
import {
  defineAuthProvider,
  type CheckoutAccess,
  type PasswordConfig,
} from "./lib";

const REFUSED: CheckoutAccess = { kind: "refused", why: "test" };

const password: PasswordConfig = {
  exchange: async ({ username }) => ({
    token: "tok",
    identity: { accountId: "primary", displayName: username },
  }),
};

test("defineAuthProvider: password kind with .password is accepted as-is", () => {
  const descriptor = {
    id: "example",
    name: "Example",
    externalService: "example",
    kind: "password" as const,
    checkoutAccess: { kind: "refused" as const, why: "test" },
    password,
  };
  expect(defineAuthProvider(descriptor)).toBe(descriptor);
});

test("defineAuthProvider: password kind without .password throws", () => {
  expect(() =>
    defineAuthProvider({
      id: "example",
      name: "Example",
      externalService: "example",
      checkoutAccess: REFUSED,
      kind: "password",
    }),
  ).toThrow(
    'defineAuthProvider("example"): kind="password" requires .password',
  );
});

test("defineAuthProvider: password kind is not satisfied by another kind's config", () => {
  expect(() =>
    defineAuthProvider({
      id: "example",
      name: "Example",
      externalService: "example",
      checkoutAccess: REFUSED,
      kind: "password",
      apiKey: { verify: async () => ({ accountId: "primary" }) },
    }),
  ).toThrow('kind="password" requires .password');
});

test("defineAuthProvider: the existing kinds still require their own config", () => {
  expect(() =>
    defineAuthProvider({
      id: "example",
      name: "Example",
      externalService: "example",
      checkoutAccess: REFUSED,
      kind: "apikey",
    }),
  ).toThrow('kind="apikey" requires .apiKey');
  expect(() =>
    defineAuthProvider({
      id: "example",
      name: "Example",
      externalService: "example",
      checkoutAccess: REFUSED,
      kind: "oauth2",
    }),
  ).toThrow('kind="oauth2" requires .oauth');
});

test("defineAuthProvider: a password provider still has its id validated", () => {
  expect(() =>
    defineAuthProvider({
      id: "Bad Id",
      name: "Example",
      externalService: "example",
      checkoutAccess: REFUSED,
      kind: "password",
      password,
    }),
  ).toThrow("id must match");
});

test("defineAuthProvider: read-only-scopes checkout access needs an oauth2 provider", () => {
  expect(() =>
    defineAuthProvider({
      id: "example",
      name: "Example",
      externalService: "example",
      kind: "password",
      checkoutAccess: { kind: "read-only-scopes", readOnlyOf: {} },
      password,
    }),
  ).toThrow('checkoutAccess "read-only-scopes" needs an oauth2 provider');
});
