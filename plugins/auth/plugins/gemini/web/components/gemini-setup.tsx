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
  GEMINI_API_KEYS_URL,
  GEMINI_BILLING_URL,
  GEMINI_PLAN_CREDITS_DOC_URL,
  GEMINI_PROJECTS_URL,
  GEMINI_PROVIDER_ID,
} from "../../core";

/** The Gemini key setup, rendered inline in its Accounts pane (`setup: { kind: "steps" }`). */
export function GeminiSetup() {
  const fetchEndpoint = useFetchEndpoint();
  const [key, setKey] = useState("");
  const [saveError, setSaveError] = useState<string | null>(null);
  const status = useAccountStatus(GEMINI_PROVIDER_ID);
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
        { provider: GEMINI_PROVIDER_ID },
        { body: { apiKey: key } },
      );
      // Keys are stored by central, on the computer: a host without it says so.
      if (saved.kind === "unavailable") {
        setSaveError(saved.message);
        return;
      }
      setKey("");
    } catch (err) {
      // Central asks the Gemini API whether the key works before storing it,
      // so a mistyped or revoked key fails HERE, in Google's words.
      setSaveError(getEndpointErrorMessage(err));
    }
  }

  return (
    <Steps>
      <Step title="Set up billing" state={connected ? "done" : "active"}>
        <Stack gap="sm">
          <StepLink href={GEMINI_BILLING_URL} label="Billing" />
          <StepLink href={GEMINI_PLAN_CREDITS_DOC_URL} label="Plan credits" />
          <StepLink href={GEMINI_PROJECTS_URL} label="Projects" />
          <StepNote>
            Image models have no free tier. With a Google AI Pro or Ultra plan,
            click Claim monthly credits in AI Studio&apos;s left menu, pick a
            project, set up a Prepay billing account (a $5 minimum purchase) and
            Redeem: the plan&apos;s monthly credit is spent before your prepaid
            balance, but only while that balance is above $0. Without a plan,
            click Set up billing in the Projects page&apos;s Billing Tier column
            and buy at least $5 of credits.
          </StepNote>
        </Stack>
      </Step>

      <Step title="Create an API key" state={connected ? "done" : "active"}>
        <Stack gap="sm">
          <StepLink href={GEMINI_API_KEYS_URL} label="API Keys" />
          <StepNote>
            On the API Keys page, click Create API key and pick the project you
            just billed (its Plan column reads Paid). Keep that project for
            equin: agents testing image generation can use its key too. Copy the
            key as shown — a new one starts with AQ. An older AIza… key works
            only once restricted to the Gemini API (Add restrictions → Restrict
            to Gemini API only); Google refuses it unrestricted.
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
          {connected ? <StepDone>Key stored and answering</StepDone> : null}
          <Input
            type="password"
            placeholder="Gemini API key"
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
