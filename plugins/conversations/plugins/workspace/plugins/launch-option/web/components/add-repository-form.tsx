import { useState } from "react";
import {
  Button,
  Input,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import { FolderPickerPopover } from "@plugins/primitives/plugins/folder-picker/web";
import {
  EndpointError,
  getEndpointErrorMessage,
  useEndpointMutation,
} from "@plugins/infra/plugins/endpoints/web";
import type { WorkspaceSpec } from "@plugins/conversations/plugins/workspace/core";
import { addProjectEndpoint } from "@plugins/conversations/plugins/workspace/plugins/repo/core";

/** The last segment of a typed folder path — the name's default. */
function folderName(path: string): string {
  return path.replace(/\/+$/, "").split("/").pop() ?? "";
}

/**
 * Add a repository: a folder (the folder picker — typed, or browsed on the
 * computer's disk) and a name, defaulting to the folder's. Add posts it
 * (`POST /api/workspace/projects`), which checks the folder first; a refusal
 * (not a git repository, no `main`, this app's own, already added) is shown
 * here and nothing is added. Once added, `onAdded` gets the new choice's spec
 * — the host selects it.
 */
export function AddRepositoryForm({
  onAdded,
  onCancel,
}: {
  onAdded: (spec: WorkspaceSpec) => void;
  onCancel: () => void;
}) {
  const [path, setPath] = useState("");
  const [name, setName] = useState("");
  const [refusal, setRefusal] = useState<string | null>(null);
  // The refusal is shown in the form, so no global toast.
  const add = useEndpointMutation(addProjectEndpoint, {
    meta: { suppressError: true },
  });
  if (add.kind === "unavailable") {
    return (
      <Text variant="body" tone="muted">
        {add.message}
      </Text>
    );
  }
  const submit = async () => {
    setRefusal(null);
    try {
      const { spec } = await add.mutateAsync({ body: { path, name } });
      onAdded(spec);
    } catch (err) {
      if (!(err instanceof EndpointError)) throw err;
      setRefusal(getEndpointErrorMessage(err));
    }
  };
  return (
    <Stack
      gap="xs"
      // Typing in the form must not drive the menu it sits in.
      onKeyDown={(e) => e.stopPropagation()}
    >
      <FolderPickerPopover
        fs="computer"
        purpose="edit"
        value={path}
        onChange={(next) => {
          setPath(next);
          setRefusal(null);
        }}
        placeholder="Repository folder — type a path or browse"
      />
      <Input
        aria-label="Repository name"
        keep={transient("a name typed while adding a repository")}
        value={name}
        placeholder={folderName(path) || "Name"}
        onChange={(e) => setName(e.target.value)}
      />
      {refusal !== null && (
        <Text variant="body" tone="destructive">
          {refusal}
        </Text>
      )}
      <Stack direction="row" gap="xs" align="center" justify="end">
        <Button variant="ghost" onClick={onCancel}>
          Cancel
        </Button>
        <Button disabled={path.trim() === ""} onClick={submit}>
          Add
        </Button>
      </Stack>
    </Stack>
  );
}
