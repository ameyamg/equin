import { defineDeploySecret } from "@plugins/apps/plugins/deploy/plugins/deploy-secrets/core";

/**
 * The user's Ubuntu Pro token (free for personal use, up to 5 machines),
 * delivered to converge like any deploy secret — set and approved in a site's
 * Settings → Secrets — but for the box: converge attaches the machine to Pro
 * with it and enables Livepatch, and it is never installed as the app's
 * credential. Optional: with no value, converge changes nothing about Pro.
 */
export const UBUNTU_PRO_TOKEN = defineDeploySecret({
  key: "UBUNTU_PRO_TOKEN",
  description:
    "Your Ubuntu Pro token (ubuntu.com/pro/dashboard): converge attaches the server to Ubuntu Pro and turns on Livepatch, so kernel security fixes apply without waiting for the weekly reboot.",
  optional: true,
  for: "box",
});

/**
 * Converge's Ubuntu Pro step. Reads `$BOX_SECRET_KEYS` and `secret_value`
 * (the delivered lines, `SECRET_CREDENTIALS_SH`), and `apt-get`.
 *
 * - No token delivered: nothing is touched — an attached box stays attached,
 *   a detached one detached (detaching is a hand step: `pro detach`).
 * - A token: the machine is attached once (`pro attach` refuses an attached
 *   machine, so a later converge only checks), with Pro's default services
 *   (ESM apps and infra, Livepatch); then Livepatch is enabled if it is not.
 *   A changed token does not re-attach an attached machine. A token that
 *   does not attach fails the converge (the user clears or fixes it); a box
 *   Livepatch cannot run on only warns, every converge.
 * - The token reaches `pro` on its stdin as an attach config
 *   (`--attach-config /dev/stdin`), never in argv, where any process could
 *   read it.
 * - Ubuntu only: a token for a box without `pro` and no `ubuntu-pro-client`
 *   package fails the converge, since the user asked for something the box
 *   cannot do.
 */
export function ubuntuProConvergeSh(): string {
  const key = UBUNTU_PRO_TOKEN.key;
  return `case " $BOX_SECRET_KEYS " in
  *" ${key} "*)
    if ! command -v pro >/dev/null 2>&1; then
      echo "[+] installing: ubuntu-pro-client (a Pro token was given)"
      apt-get install -y ubuntu-pro-client
    fi
    # A \`pro api\` answer, required to be a success. Its stdout is the answer
    # alone (the client skips its "new version" notice for \`api\`), written
    # by json.dumps with sort_keys and default separators
    # (uaclient/data_types.py to_json, client 37) — so a field reads as
    # \`"name": value\`. An answer in any other shape stops the converge
    # rather than being guessed at.
    pro_api() {
      _a="$(pro api "$1")"
      case "$_a" in
        *'"result": "success"'*) printf '%s' "$_a" ;;
        *) echo "converge: pro api $1 did not answer a success: $_a" >&2; return 1 ;;
      esac
    }
    _attached="$(pro_api u.pro.status.is_attached.v1)"
    case "$_attached" in
      *'"is_attached": true'*) echo "[=] Ubuntu Pro attached" ;;
      *'"is_attached": false'*)
        # \`pro attach\` also exits non-zero when it attached but a default
        # service would not turn on, so its status alone does not say
        # whether the machine is attached: read it again.
        if printf 'token: %s\\n' "$(secret_value ${key})" | pro attach --attach-config /dev/stdin >/dev/null; then
          echo "[+] Ubuntu Pro attached"
        elif case "$(pro_api u.pro.status.is_attached.v1)" in *'"is_attached": true'*) true ;; *) false ;; esac; then
          echo "[+] Ubuntu Pro attached (a default service did not turn on — see above)"
        else
          echo "converge: Ubuntu Pro did not attach with the token given (see above) — fix or clear UBUNTU_PRO_TOKEN in the site's Settings → Secrets" >&2
          exit 1
        fi
        ;;
      *) echo "converge: cannot read whether Ubuntu Pro is attached: $_attached" >&2; exit 1 ;;
    esac
    _services="$(pro_api u.pro.status.enabled_services.v1)"
    case "$_services" in
      *'"name": "livepatch"'*) echo "[=] Livepatch on" ;;
      *'"enabled_services": ['*)
        # A box Livepatch cannot run on (its kernel, a container) refuses
        # this every time. Warn, never fail: the box is converged and the
        # weekly reboot window still applies kernel fixes.
        if pro enable livepatch --assume-yes >/dev/null; then
          echo "[+] Livepatch on"
        else
          echo "!!! WARNING: Livepatch would not turn on (see above); kernel fixes wait for the weekly reboot window." >&2
        fi
        ;;
      *) echo "converge: cannot read Ubuntu Pro's enabled services: $_services" >&2; exit 1 ;;
    esac
    ;;
  *)
    echo "[=] Ubuntu Pro: no token given, left as it is"
    ;;
esac
`;
}
