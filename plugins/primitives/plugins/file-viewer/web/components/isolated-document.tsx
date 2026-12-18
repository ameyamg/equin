import type { ContentTrust } from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import { InlineFrame } from "@plugins/primitives/plugins/embed/plugins/frame/web";
import { frameAllowances, isolateHtml } from "../internal/isolate";

/**
 * HTML a renderer shows as a page of its own: in a sandboxed `srcdoc` frame,
 * an opaque origin under the preview policy of its `trust` (`isolateHtml`),
 * so it can neither read nor reach the app, and its styles never touch the
 * app's. The user's own page runs its scripts; a stranger's runs none and
 * fetches nothing it names (no tracking pixel, no remote font).
 *
 * A renderer that converts a file to HTML itself (a Word document)
 * passes `"untrusted"` whatever the file's trust: its output is
 * static, needs no script, and carries everything inline.
 */
export function IsolatedDocument({
  html,
  trust,
  title,
  className = "block h-full w-full border-0 bg-white",
}: {
  html: string;
  trust: ContentTrust;
  /** The frame's accessible name: the file's name. */
  title: string;
  className?: string;
}) {
  return (
    <InlineFrame
      title={title}
      html={isolateHtml(html, trust)}
      scheme="light"
      allow={frameAllowances(trust)}
      className={className}
    />
  );
}
