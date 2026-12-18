/**
 * `put` — the ONE way a generated file lands on the host.
 *
 * The caller stages its content at `$(staged "$1")` — a file in the script's
 * own private `$STAGE` dir, never beside the target; this applies the mode and
 * owner, then replaces the target **only when the content actually differs**.
 * Two things fall out of that, and converge depends on both:
 *
 * - The log stops lying. `[=]` is the return value of a comparison, not a
 *   string the step prints because it assumes it changed nothing.
 * - The mtime becomes meaningful. An unchanged file keeps its old timestamp,
 *   which is what the restart gate reads to decide whether the running process
 *   is older than its configuration.
 *
 * - An unchanged file leaves its DIRECTORY alone too. The restart gate also
 *   reads directory mtimes (the credentials dir and the drop-in dir, so a
 *   removed entry counts), and a staging file created and removed beside the
 *   target moves its directory's mtime on every run: until 2026-11-12 the
 *   drop-in's `.new` made every converge restart the site — a visitor-facing
 *   gap on each deploy, on top of ship's own restart. Staging outside the
 *   target's dir makes that impossible: the target's dir is written only when
 *   the target changes.
 *
 * Mode and owner are re-applied either way, so a hand-`chmod`ded file still
 * converges back without counting as a content change. A missing target makes
 * `cmp` fail, i.e. "changed" — which is correct on a bare host.
 *
 * Exported as its own constant so the tests exercise the exact text that ships.
 * It lives here because every box-access step is written through it, by
 * converge (a site's box) and by the box base script (a box with no site).
 */
export const PUT_HELPER_SH = `# Returns 0 when the file changed, 1 when the host was already correct.
# $STAGE is private (mktemp -d: 0700) and removed when the script exits.
STAGE="$(mktemp -d)"
trap 'rm -rf -- "$STAGE"' EXIT
# Where a caller stages the content of target $1: one file per target path.
staged() {
  printf '%s/%s' "$STAGE" "$(printf '%s' "$1" | tr '/' '%')"
}
put() {
  _t=$1
  _mode=$2
  _own=$3
  _s="$(staged "$_t")"
  if cmp -s "$_s" "$_t" 2>/dev/null; then
    rm -f "$_s"
    chmod "$_mode" "$_t"
    [ "$_own" = "-" ] || chown "$_own" "$_t"
    return 1
  fi
  # Into the target's dir only now that it changes; the final rename is atomic.
  mv -f "$_s" "$_t.new"
  chmod "$_mode" "$_t.new"
  [ "$_own" = "-" ] || chown "$_own" "$_t.new"
  mv -f "$_t.new" "$_t"
  return 0
}`;
