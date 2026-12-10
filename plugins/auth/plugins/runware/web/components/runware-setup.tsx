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
import { RUNWARE_DASHBOARD_URL, RUNWARE_PROVIDER_ID } from "../../core";

/** The Runware key setup, rendered inline in its Accounts pane (`setup: { kind: "steps" }`). */
export function RunwareSetup() {
  const fetchEndpoint = useFetchEndpoint();
  const [key, setKey] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const status = useAccountStatus(RUNWARE_PROVIDER_ID);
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
        { provider: RUNWARE_PROVIDER_ID },
        { body: { apiKey: key } },
      );
      // Keys are stored by central, on the computer: a host without it says so.
      if (saved.kind === "unavailable") {
        setSaveError(saved.message);
        return;
      }
      setKey("");
    } catch (err) {
      // Central asks Runware whether it knows the key before storing it, so a
      // mistyped or deleted key fails HERE, in Runware's words.
      setSaveError(getEndpointErrorMessage(err));
    }
  }

  return (
    <Steps>
      <Step title="Create an API key" state={connected ? "done" : "active"}>
        <Stack gap="sm">
          <StepLink href={RUNWARE_DASHBOARD_URL} />
          <StepNote>
            Sign in to Runware, open API Keys and click Create Key. The key
            generates images paid from your Runware balance, and reads only that
            Runware workspace&apos;s account.
          </StepNote>
        </Stack>
      </Step>

      <Step title="Add funds" state={connected ? "done" : "active"}>
        <StepNote>
          Every image is paid from the workspace&apos;s balance: add funds in
          Runware&apos;s billing settings (from $20). An image costs a few
          cents.
        </StepNote>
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
            placeholder="Runware API key"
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
