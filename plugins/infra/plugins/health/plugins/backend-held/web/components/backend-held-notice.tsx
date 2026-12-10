import { useNotificationsChannelStatuses } from "@plugins/network/plugins/live/plugins/live-state/web";
import { Card } from "@plugins/primitives/plugins/css/plugins/card/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { StatusDot } from "@plugins/primitives/plugins/css/plugins/status-dot/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { BackendHeldLayer } from "../internal/layer";
import { useBackendHold } from "../internal/use-backend-hold";

/**
 * Over a tab whose backend is held: the hold's reason ("Migrating PostgreSQL
 * 18 → 19 (about 3 minutes)") and that the tab carries on once it is back — what a
 * fresh page load gets as the gateway's held page, for a tab that was already
 * open. Gone the moment the hold ends; the tab's socket reconnects on its own.
 */
export function BackendHeldNotice() {
  const { worktree } = useNotificationsChannelStatuses();
  const hold = useBackendHold(
    worktree === "connecting" || worktree === "reconnecting",
  );
  if (!hold.held) return null;
  return (
    <ViewportOverlay layer={BackendHeldLayer} className="bg-background/70">
      <Center axis="both" className="size-full" role="status">
        <Card className="max-w-md">
          <Stack gap="sm" align="center">
            <StatusDot tone="attention" moving />
            <Text variant="heading" as="h1" className="text-center">
              {hold.reason}
            </Text>
            <Text variant="body" tone="muted" className="text-center">
              This tab carries on by itself once the app is back.
            </Text>
          </Stack>
        </Card>
      </Center>
    </ViewportOverlay>
  );
}
