import { describe, expect, test } from "bun:test";
import {
  bytesToBase64url,
  derToRawSignature,
  statementChallenge,
  verifyAssertion,
  verifyRegistration,
  WebAuthnError,
} from "./webauthn";

const ORIGIN = "http://equin.localhost:8700";
const RP_ID = "equin.localhost";
const utf8 = (t: string) => new TextEncoder().encode(t);

/** raw r‖s → DER, as an authenticator signs. */
function rawToDer(raw: Uint8Array): Uint8Array {
  const int = (b: Uint8Array): number[] => {
    let i = 0;
    while (i < b.length - 1 && b[i] === 0) i++;
    const v = Array.from(b.subarray(i));
    return (v[0] ?? 0) & 0x80 ? [0, ...v] : v;
  };
  const r = int(raw.subarray(0, 32));
  const s = int(raw.subarray(32));
  const body = [0x02, r.length, ...r, 0x02, s.length, ...s];
  return new Uint8Array([0x30, body.length, ...body]);
}

async function authData(rpId: string, flags: number): Promise<Uint8Array> {
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", utf8(rpId)),
  );
  const out = new Uint8Array(37);
  out.set(hash, 0);
  out[32] = flags;
  return out;
}

async function passkey() {
  const pair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"],
  );
  const spki = new Uint8Array(
    await crypto.subtle.exportKey("spki", pair.publicKey),
  );
  return { pair, publicKey: bytesToBase64url(spki) };
}

async function sign(
  key: CryptoKey,
  statement: string,
  over: { origin?: string; rpId?: string; flags?: number; type?: string } = {},
) {
  const clientData = utf8(
    JSON.stringify({
      type: over.type ?? "webauthn.get",
      challenge: await statementChallenge(statement),
      origin: over.origin ?? ORIGIN,
    }),
  );
  const auth = await authData(over.rpId ?? RP_ID, over.flags ?? 0x05);
  const signed = new Uint8Array(auth.length + 32);
  signed.set(auth, 0);
  signed.set(
    new Uint8Array(await crypto.subtle.digest("SHA-256", clientData)),
    auth.length,
  );
  const raw = new Uint8Array(
    await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key, signed),
  );
  return {
    clientDataJSON: bytesToBase64url(clientData),
    authenticatorData: bytesToBase64url(auth),
    signature: bytesToBase64url(rawToDer(raw)),
  };
}

describe("verifyAssertion", () => {
  test("accepts the passkey's signature of the statement", async () => {
    const { pair, publicKey } = await passkey();
    const statement = '{"a":1}';
    const proof = await sign(pair.privateKey, statement);
    await verifyAssertion({
      statement,
      publicKey,
      origin: ORIGIN,
      rpId: RP_ID,
      ...proof,
    });
  });

  test("refuses another statement, origin, site, a missing UV, another key", async () => {
    const { pair, publicKey } = await passkey();
    const other = await passkey();
    const statement = '{"a":1}';
    const base = { statement, publicKey, origin: ORIGIN, rpId: RP_ID };
    const cases: [() => Promise<void>, RegExp][] = [
      [
        async () =>
          verifyAssertion({
            ...base,
            statement: '{"a":2}',
            ...(await sign(pair.privateKey, statement)),
          }),
        /another statement/,
      ],
      [
        async () =>
          verifyAssertion({
            ...base,
            ...(await sign(pair.privateKey, statement, {
              origin: "http://x.localhost:1",
            })),
          }),
        /signed on/,
      ],
      [
        async () =>
          verifyAssertion({
            ...base,
            ...(await sign(pair.privateKey, statement, {
              rpId: "x.localhost",
            })),
          }),
        /not made for/,
      ],
      [
        async () =>
          verifyAssertion({
            ...base,
            ...(await sign(pair.privateKey, statement, { flags: 0x01 })),
          }),
        /did not verify the user/,
      ],
      [
        async () =>
          verifyAssertion({
            ...base,
            ...(await sign(pair.privateKey, statement, {
              type: "webauthn.create",
            })),
          }),
        /not webauthn.get/,
      ],
      [
        async () =>
          verifyAssertion({
            ...base,
            publicKey: other.publicKey,
            ...(await sign(pair.privateKey, statement)),
          }),
        /does not verify/,
      ],
    ];
    for (const [run, msg] of cases) {
      const err = await run().then(
        () => null,
        (e: unknown) => e,
      );
      expect(err).toBeInstanceOf(WebAuthnError);
      expect((err as Error).message).toMatch(msg);
    }
  });
});

describe("verifyRegistration", () => {
  test("accepts a create on this site with UV, refuses another origin", async () => {
    const { publicKey } = await passkey();
    const reg = async (origin: string) => ({
      publicKey,
      origin: ORIGIN,
      rpId: RP_ID,
      clientDataJSON: bytesToBase64url(
        utf8(
          JSON.stringify({ type: "webauthn.create", challenge: "x", origin }),
        ),
      ),
      authenticatorData: bytesToBase64url(await authData(RP_ID, 0x45)),
    });
    await verifyRegistration(await reg(ORIGIN));
    const err = await verifyRegistration(
      await reg("http://evil.localhost"),
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(WebAuthnError);
  });
});

describe("derToRawSignature", () => {
  test("pads short integers and strips a sign byte", () => {
    const raw = new Uint8Array(64);
    raw[31] = 1;
    raw[32] = 0x80;
    expect(derToRawSignature(rawToDer(raw))).toEqual(raw);
  });
  test("refuses garbage", () => {
    expect(() => derToRawSignature(new Uint8Array([1, 2, 3]))).toThrow(
      WebAuthnError,
    );
  });
});
