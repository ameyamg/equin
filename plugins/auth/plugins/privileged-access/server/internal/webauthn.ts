// WebAuthn verification over WebCrypto (every host has it): an ES256
// assertion over a statement's challenge, and the first passkey's
// registration. What a verifier checks is the design's list
// (`research/2026-11-27-global-main-write-gate-privileged-access.md`, "The
// signed statement"): the type, the challenge, the origin, rpIdHash, the UP
// and UV flags, and the signature over authenticatorData ‖ sha256(clientDataJSON).

const FLAG_UP = 0x01;
const FLAG_UV = 0x04;

/** A verification that failed, and why — the sentence the user is shown. */
export class WebAuthnError extends Error {}

export function base64urlToBytes(text: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(text))
    throw new WebAuthnError("a passkey field is not base64url");
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function bytesToBase64url(bytes: Uint8Array): string {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function sha256(
  bytes: Uint8Array<ArrayBuffer>,
): Promise<Uint8Array<ArrayBuffer>> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

const utf8 = (text: string): Uint8Array<ArrayBuffer> =>
  new TextEncoder().encode(text) as Uint8Array<ArrayBuffer>;

function equalBytes(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** The base64url challenge a statement is signed under: sha256 of its canonical bytes. */
export async function statementChallenge(statement: string): Promise<string> {
  return bytesToBase64url(await sha256(utf8(statement)));
}

interface ClientData {
  type: string;
  challenge: string;
  origin: string;
}

function readClientData(bytes: Uint8Array): ClientData {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
  } catch (err) {
    if (!(err instanceof SyntaxError)) throw err;
    throw new WebAuthnError("the passkey's client data is not JSON");
  }
  if (
    typeof parsed !== "object" ||
    parsed === null ||
    !("type" in parsed) ||
    !("challenge" in parsed) ||
    !("origin" in parsed) ||
    typeof parsed.type !== "string" ||
    typeof parsed.challenge !== "string" ||
    typeof parsed.origin !== "string"
  )
    throw new WebAuthnError(
      "the passkey's client data lacks type, challenge or origin",
    );
  // A passkey used from a frame of another site: never one of ours.
  if ("crossOrigin" in parsed && parsed.crossOrigin === true)
    throw new WebAuthnError("the passkey was used from another site's frame");
  return {
    type: parsed.type,
    challenge: parsed.challenge,
    origin: parsed.origin,
  };
}

async function checkAuthenticatorData(
  authData: Uint8Array,
  rpId: string,
): Promise<void> {
  if (authData.length < 37)
    throw new WebAuthnError("the passkey's authenticator data is too short");
  if (!equalBytes(authData.subarray(0, 32), await sha256(utf8(rpId))))
    throw new WebAuthnError(`the passkey was not made for ${rpId}`);
  const flags = authData[32] ?? 0;
  if ((flags & FLAG_UP) === 0)
    throw new WebAuthnError("the passkey reported no user presence");
  if ((flags & FLAG_UV) === 0)
    throw new WebAuthnError(
      "the passkey did not verify the user (Touch ID or the device password)",
    );
}

/** A DER ECDSA signature as WebCrypto's raw r ‖ s (32 bytes each, P-256). */
export function derToRawSignature(der: Uint8Array): Uint8Array<ArrayBuffer> {
  const fail = (): never => {
    throw new WebAuthnError(
      "the passkey's signature is not a DER ECDSA signature",
    );
  };
  let i = 0;
  if (der[i++] !== 0x30) fail();
  const seqLen = der[i++] ?? fail();
  if (seqLen + 2 !== der.length) fail();
  const out = new Uint8Array(64);
  for (const offset of [0, 32]) {
    if (der[i++] !== 0x02) fail();
    const len = der[i++] ?? fail();
    let int = der.subarray(i, i + len);
    i += len;
    while (int.length > 32 && int[0] === 0) int = int.subarray(1);
    if (int.length > 32) fail();
    out.set(int, offset + 32 - int.length);
  }
  if (i !== der.length) fail();
  return out;
}

/** Import an ES256 public key (SPKI DER, base64url); throws when it is not one. */
export async function importApproverKey(publicKey: string): Promise<CryptoKey> {
  try {
    return await crypto.subtle.importKey(
      "spki",
      base64urlToBytes(publicKey),
      { name: "ECDSA", namedCurve: "P-256" },
      false,
      ["verify"],
    );
  } catch (err) {
    if (err instanceof WebAuthnError) throw err;
    throw new WebAuthnError(
      `the passkey's public key is not an ES256 (P-256) key: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

/**
 * Verify one assertion (`navigator.credentials.get`) of `statement` by the
 * passkey whose key is `publicKey`, on `origin` / `rpId`. Throws a
 * {@link WebAuthnError} naming what failed.
 */
export async function verifyAssertion(args: {
  statement: string;
  publicKey: string;
  origin: string;
  rpId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}): Promise<void> {
  const clientBytes = base64urlToBytes(args.clientDataJSON);
  const client = readClientData(clientBytes);
  if (client.type !== "webauthn.get")
    throw new WebAuthnError(
      `the passkey answered ${client.type}, not webauthn.get`,
    );
  if (client.challenge !== (await statementChallenge(args.statement)))
    throw new WebAuthnError("the passkey signed another statement");
  if (client.origin !== args.origin)
    throw new WebAuthnError(
      `the passkey signed on ${client.origin}, not ${args.origin}`,
    );
  const authData = base64urlToBytes(args.authenticatorData);
  await checkAuthenticatorData(authData, args.rpId);
  const signed = new Uint8Array(authData.length + 32);
  signed.set(authData, 0);
  signed.set(await sha256(clientBytes), authData.length);
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" },
    await importApproverKey(args.publicKey),
    derToRawSignature(base64urlToBytes(args.signature)),
    signed,
  );
  if (!ok) throw new WebAuthnError("the passkey's signature does not verify");
}

/**
 * Check a registration (`navigator.credentials.create`) on `origin` / `rpId`:
 * the type, the origin, the flags and that the key imports. Its challenge is
 * not bound to anything (the first passkey is trusted on first use, see the
 * plugin's CLAUDE.md); the approval it is made for then proves the key with an
 * assertion.
 */
export async function verifyRegistration(args: {
  publicKey: string;
  origin: string;
  rpId: string;
  clientDataJSON: string;
  authenticatorData: string;
}): Promise<void> {
  const client = readClientData(base64urlToBytes(args.clientDataJSON));
  if (client.type !== "webauthn.create")
    throw new WebAuthnError(
      `the passkey answered ${client.type}, not webauthn.create`,
    );
  if (client.origin !== args.origin)
    throw new WebAuthnError(
      `the passkey was made on ${client.origin}, not ${args.origin}`,
    );
  await checkAuthenticatorData(
    base64urlToBytes(args.authenticatorData),
    args.rpId,
  );
  await importApproverKey(args.publicKey);
}
