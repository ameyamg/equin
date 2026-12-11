import { useState } from "react";
import { transient } from "@plugins/primitives/plugins/kept-state/core";
import {
  Button,
  Input,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import {
  Steps,
  Step,
  StepLink,
  StepDone,
  StepNote,
} from "@plugins/primitives/plugins/setup-steps/web";
import {
  getEndpointErrorMessage,
  useFetchEndpoint,
} from "@plugins/infra/plugins/endpoints/web";
import { setApiKey } from "@plugins/auth/core";
import { useAccountStatus } from "@plugins/auth/web";
import {
  foldResource,
  ResourceErrorInline,
} from "@plugins/network/plugins/live/plugins/live-state/web";
import {
  ANTHROPIC_ADMIN_KEYS_URL,
  ANTHROPIC_ADMIN_PROVIDER_ID,
} from "../../core";

/** The Anthropic Admin key setup, rendered inline in its Accounts pane (`setup: { kind: "steps" }`). */
export function AnthropicAdminSetup() {
  const fetchEndpoint = useFetchEndpoint();
  const [key, setKey] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const status = useAccountStatus(ANTHROPIC_ADMIN_PROVIDER_ID);
  const connected = foldResource(status, {
    loading: () => false,
    error: () => false,
    unavailable: () => false,
    ready: (account) => account?.connected ?? false,
  });

  async function save() {
    setSaveError(null);
    try {
      const saved = await fetchEndpoint(
        setApiKey,
        { provider: ANTHROPIC_ADMIN_PROVIDER_ID },
        { body: { apiKey: key } },
      );
      // Keys are stored by central, on the computer: a host without it says so.
      if (saved.kind === "unavailable") {
        setSaveError(saved.message);
        return;
      }
      setKey("");
    } catch (err) {
      // Central asks the Admin API whether it knows the key before storing it,
      // so a mistyped key, or an ordinary API key, fails HERE.
      setSaveError(getEndpointErrorMessage(err));
    }
  }

  return (
    <Steps>
      <Step title="Create an Admin key" state={connected ? "done" : "active"}>
        <Stack gap="sm">
          <StepLink href={ANTHROPIC_ADMIN_KEYS_URL} />
          <StepNote>
            In the Anthropic Console, open Settings → Admin keys and click
            Create admin key. Only organization admins can. equin uses it only
            to read the organization&apos;s cost report; it is handed to main,
            never to agents&apos; worktrees, since an Admin key can also manage
            the organization&apos;s keys and members.
          </StepNote>
        </Stack>
      </Step>

      <Step title="Paste the key" state={connected ? "done" : "active"}>
        <Stack gap="sm">
          {status.status === "error" && (
            <ResourceErrorInline
              variant="inline"
              subject="whether a key is stored"
              error={status.error}
              refetch={status.refetch}
            />
          )}
          {connected ? <StepDone>Key stored and accepted</StepDone> : null}
          <Input
            type="password"
            placeholder="Anthropic Admin key (sk-ant-admin…)"
            keep={transient("secret: never written to browser storage")}
            value={key}
            onChange={(e) => setKey(e.target.value)}
          />
          <Button variant="default" disabled={!key} onClick={save}>
            {connected ? "Replace key" : "Save key"}
          </Button>
          {saveError ? (
            <Text as="p" variant="caption" className="text-destructive">
              {saveError}
            </Text>
          ) : null}
        </Stack>
      </Step>
    </Steps>
  );
}
