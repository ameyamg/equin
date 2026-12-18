import { useEffect, useState } from "react";
import {
  type FileSource,
  locationName,
} from "@plugins/infra/plugins/paths/plugins/file-systems/core";
import {
  fileBytesUnavailableMessage,
  useFileBytes,
} from "@plugins/infra/plugins/paths/plugins/file-systems/web";
import { Loading } from "@plugins/primitives/plugins/loading/web";
import { Placeholder } from "@plugins/primitives/plugins/css/plugins/placeholder/web";
import { PaneMessage } from "@plugins/primitives/plugins/pane/web";
import { IsolatedDocument } from "./isolated-document";

/** A file format turned into one static HTML page (styles and images inline). */
export type DocumentConverter = (bytes: ArrayBuffer) => Promise<string>;

/** A finished conversion, of the bytes it was made from. */
type Conversion =
  | { kind: "done"; bytes: ArrayBuffer; html: string }
  | { kind: "failed"; bytes: ArrayBuffer; message: string };

/**
 * A file a renderer converts to HTML in the page (a Word document),
 * shown as that page: its bytes read (`useFileBytes`), handed
 * to `convert`, and the result drawn in an `IsolatedDocument` under the
 * stranger's policy whatever the file's trust — converted output is static,
 * so it runs no script and fetches nothing, and a converter's mistake (a URL
 * the file names left in the output) is stopped by the frame, not trusted.
 *
 * `convert` must be stable (a module-level function): the file is converted
 * again only when its bytes change. A file the converter cannot read says so
 * with the converter's own message; the host's Download stays beside it.
 */
export function ConvertedDocument({
  file,
  convert,
}: {
  file: FileSource;
  convert: DocumentConverter;
}) {
  const state = useFileBytes(file);
  const bytes = state.kind === "ok" ? state.bytes : null;
  const [conversion, setConversion] = useState<Conversion | null>(null);

  useEffect(() => {
    if (bytes === null) return;
    let current = true;
    convert(bytes).then(
      (html) => {
        if (current) setConversion({ kind: "done", bytes, html });
      },
      (err: unknown) => {
        if (!current) return;
        setConversion({
          kind: "failed",
          bytes,
          message: err instanceof Error ? err.message : String(err),
        });
      },
    );
    return () => {
      current = false;
    };
  }, [bytes, convert]);

  if (state.kind === "unavailable") {
    return (
      <PaneMessage>
        <Placeholder tone="error">
          {fileBytesUnavailableMessage(state)}
        </Placeholder>
      </PaneMessage>
    );
  }
  if (state.kind === "error") {
    return (
      <PaneMessage>
        <Placeholder tone="error">
          {state.message || "Failed to load file."}
        </Placeholder>
      </PaneMessage>
    );
  }
  // Converting, or a conversion of earlier bytes: wait for this file's.
  if (state.kind === "loading" || conversion?.bytes !== bytes) {
    return (
      <PaneMessage>
        <Loading />
      </PaneMessage>
    );
  }
  switch (conversion.kind) {
    case "failed":
      return (
        <PaneMessage>
          <Placeholder tone="error">
            This file could not be read: {conversion.message}
          </Placeholder>
        </PaneMessage>
      );
    case "done":
      return (
        <IsolatedDocument
          title={locationName(file)}
          html={conversion.html}
          trust="untrusted"
        />
      );
  }
}
