/**
 * The host-key pin `./equin box enroll` takes from the user's own
 * `known_hosts`: `ssh-keygen -F <host>`'s output, as plain lines for
 * `hostSpec` (`host`, or `[host]:port`).
 *
 * Its lines are `# Host … found: line N` comments, then
 * `<host or |1|hash> <type> <base64> [comment]`. A hashed or multi-name host
 * field is rewritten to `hostSpec` (the name it was found under); a marker
 * line (`@revoked`, `@cert-authority`) is not a key to pin, and neither is
 * anything that does not read as a key.
 */
export function pinnedHostLines(
  keygenOutput: string,
  hostSpec: string,
): string[] {
  const lines: string[] = [];
  for (const line of keygenOutput.split("\n")) {
    const parts = line.trim().split(/\s+/);
    const [host, type, key] = parts;
    if (host === undefined || type === undefined || key === undefined) continue;
    if (host.startsWith("#") || host.startsWith("@")) continue;
    if (!/^(ssh-|ecdsa-|sk-)[a-z0-9@.-]+$/.test(type)) continue;
    // Every SSH key blob opens with a 4-byte length: "AAAA" in base64.
    if (!/^AAAA[A-Za-z0-9+/]+=*$/.test(key)) continue;
    const pinned = `${hostSpec} ${type} ${key}`;
    if (!lines.includes(pinned)) lines.push(pinned);
  }
  return lines;
}
