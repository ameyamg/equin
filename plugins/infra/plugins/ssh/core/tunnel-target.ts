/**
 * Where a tunnel's forwards land on the remote host: its loopback, literally
 * this address (`-L <socket>:127.0.0.1:<port>`). sshd's `permitopen` does no
 * name lookup, so a key line's `permitopen` must spell the very same literal
 * (`deploy/box-link/link-key` builds its line from this constant).
 */
export const TUNNEL_REMOTE_HOST = "127.0.0.1";
