/**
 * The strict mode every script `runScript` runs on a host opens with (converge,
 * activate, restart), and the report of the command that stopped it.
 *
 * `set -e` stops a script at the first failing command and says nothing: a
 * failure whose output was captured (`out="$(…)"`) or silenced (`>/dev/null`)
 * ends the run with no line naming it (drun-1796746535-fiyi13 stopped right
 * after "wrote root's tier-3 key" with no reason given). The ERR trap names the
 * exit status, the line, the command and the step (the `# ── N. …` header the
 * line — or, inside a function, its outermost call — sits under, read back from
 * the script itself, which `runScript` runs as `bash <path>`).
 *
 * `-E` hands the trap to functions; command substitutions inherit it too, where
 * an expected failure (`x="$(grep …)" || true`) would fire it, so only the
 * script's own process reports (`BASH_SUBSHELL` 0). In the main process the
 * trap fires exactly where `set -e` stops the script — and only then: under
 * `set +e` (activate's best-effort revert) a failure is tolerated and says
 * nothing, and the first report disarms the trap, since `$BASH_COMMAND` is no
 * longer updated while the EXIT trap runs. With `pipefail`, a failed pipeline
 * is named by its last command (the line still points at the pipeline).
 */
export const REMOTE_SCRIPT_STRICT_SH = `set -Eeuo pipefail
remote_failed() { # <exit> <line> <command>
  [ "$BASH_SUBSHELL" = 0 ] && [[ $- == *e* ]] || return 0
  trap - ERR
  local at="$2" i step=""
  for (( i = 1; i < \${#BASH_LINENO[@]} - 1; i++ )); do at="\${BASH_LINENO[i]}"; done
  [ -r "$0" ] && step="$(awk -v n="$at" 'NR <= n && /^# ── / { h = $0 } END { sub(/^# ── /, "", h); sub(/ *─+ *$/, "", h); print h }' "$0" 2>/dev/null)" || true
  echo "[!!] failed (exit $1) at line $2\${step:+ in step \\"$step\\"}: $3" >&2
}
trap 'remote_failed "$?" "$LINENO" "$BASH_COMMAND"' ERR
`;
