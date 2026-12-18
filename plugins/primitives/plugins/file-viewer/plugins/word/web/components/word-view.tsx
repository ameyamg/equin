import type { FileRendererProps } from "@plugins/primitives/plugins/file-viewer/web";
import { lazyComponent } from "@plugins/primitives/plugins/lazy-component/web";

/**
 * The Word preview, loaded on first mount: docx-preview is fetched only when
 * a document is opened, never in the plugin-boot wave.
 */
export const WordView = lazyComponent<FileRendererProps>(() =>
  import("./word-view-impl").then((m) => ({ default: m.WordViewImpl })),
);
