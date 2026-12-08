// The browser half of the ceremony: make a passkey (navigator.credentials
// .create) and sign a statement with one (…get), each binary part handed to
// the server as base64url. The challenge is always sha256 of the canonical
// statement, so what the passkey signs is exactly what the server records.

export function toBase64url(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(b64 + "=".repeat((4 - (b64.length % 4)) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function challengeOf(statement: string): Promise<ArrayBuffer> {
  return crypto.subtle.digest("SHA-256", new TextEncoder().encode(statement));
}

/** This page's site: the origin a statement names and the rpId its passkeys live on. */
export function pageSite(): { origin: string; rpId: string } {
  return { origin: location.origin, rpId: location.hostname };
}

/** Whether this browser has a passkey authenticator built in (Touch ID, Windows Hello). */
export async function hasPlatformAuthenticator(): Promise<boolean> {
  if (typeof PublicKeyCredential === "undefined") return false;
  return PublicKeyCredential.isUserVerifyingPlatformAuthenticatorAvailable();
}

/** A new passkey, as the server registers it. */
export interface NewPasskey {
  credentialId: string;
  publicKey: string;
  clientDataJSON: string;
  authenticatorData: string;
}

/**
 * Make a passkey for this site (ES256, user verification required). Throws
 * when the user cancels or the browser refuses (the caller shows it).
 */
export async function createPasskey(args: {
  userName: string;
  displayName: string;
  /** Platform (Touch ID) or a roaming / password-manager one (Proton Pass). */
  attachment?: "platform" | "cross-platform";
  excludeCredentialIds: readonly string[];
}): Promise<NewPasskey> {
  const created = await navigator.credentials.create({
    publicKey: {
      rp: { id: location.hostname, name: "equin main" },
      user: {
        id: crypto.getRandomValues(new Uint8Array(16)),
        name: args.userName,
        displayName: args.displayName,
      },
      challenge: crypto.getRandomValues(new Uint8Array(32)),
      pubKeyCredParams: [{ type: "public-key", alg: -7 }],
      authenticatorSelection: {
        userVerification: "required",
        residentKey: "preferred",
        ...(args.attachment === undefined
          ? {}
          : { authenticatorAttachment: args.attachment }),
      },
      excludeCredentials: args.excludeCredentialIds.map((id) => ({
        type: "public-key" as const,
        id: fromBase64url(id),
      })),
      attestation: "none",
      timeout: 120_000,
    },
  });
  if (!(created instanceof PublicKeyCredential))
    throw new Error("The browser made no passkey.");
  const response = created.response;
  if (!(response instanceof AuthenticatorAttestationResponse))
    throw new Error("The browser answered no registration.");
  // Above the browser floor (Firefox < 119 has none of the three): the key
  // would otherwise have to be read out of the CBOR attestation by hand.
  if (
    typeof response.getPublicKey !== "function" ||
    typeof response.getPublicKeyAlgorithm !== "function" ||
    typeof response.getAuthenticatorData !== "function"
  )
    throw new Error(
      "This browser cannot hand equin the new passkey's key: make it in Chrome, Safari or Firefox 119+.",
    );
  const publicKey = response.getPublicKey();
  if (publicKey === null || response.getPublicKeyAlgorithm() !== -7)
    throw new Error(
      "The passkey is not an ES256 key: equin can only verify ES256.",
    );
  return {
    credentialId: toBase64url(created.rawId),
    publicKey: toBase64url(publicKey),
    clientDataJSON: toBase64url(response.clientDataJSON),
    authenticatorData: toBase64url(response.getAuthenticatorData()),
  };
}

/** A signature of a statement, as the server verifies it. */
export interface PasskeySignature {
  kind: "passkey";
  credentialId: string;
  clientDataJSON: string;
  authenticatorData: string;
  signature: string;
}

/** Sign `statement` with one of `credentialIds` (Touch ID / the device password). */
export async function signStatement(
  statement: string,
  credentialIds: readonly string[],
): Promise<PasskeySignature> {
  const got = await navigator.credentials.get({
    publicKey: {
      rpId: location.hostname,
      challenge: await challengeOf(statement),
      allowCredentials: credentialIds.map((id) => ({
        type: "public-key" as const,
        id: fromBase64url(id),
      })),
      userVerification: "required",
      timeout: 120_000,
    },
  });
  if (!(got instanceof PublicKeyCredential))
    throw new Error("The browser gave no signature.");
  const response = got.response;
  if (!(response instanceof AuthenticatorAssertionResponse))
    throw new Error("The browser answered no assertion.");
  return {
    kind: "passkey",
    credentialId: toBase64url(got.rawId),
    clientDataJSON: toBase64url(response.clientDataJSON),
    authenticatorData: toBase64url(response.authenticatorData),
    signature: toBase64url(response.signature),
  };
}
