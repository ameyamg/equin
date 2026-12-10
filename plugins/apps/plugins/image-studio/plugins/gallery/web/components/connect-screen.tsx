import type { ReactNode } from "react";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { useOpenPane } from "@plugins/primitives/plugins/pane/web";
import { accountPane } from "@plugins/auth/web";
import type { ModelAccess } from "@plugins/apps/plugins/image-studio/plugins/canvas/web";

/**
 * No image model can be used yet: the providers the catalog lists (each its
 * own name, from the catalog — this screen names none), each opening its row
 * in Settings → Accounts, where its key is pasted and checked.
 */
export function ConnectScreen({ access }: { access: ModelAccess }): ReactNode {
  const openPane = useOpenPane();
  const accounts = access.providers.flatMap((p) =>
    p.entry.authProviderId === null
      ? []
      : [
          {
            id: p.entry.id,
            label: p.entry.label,
            accountId: p.entry.authProviderId,
          },
        ],
  );
  return (
    <Center className="studio-empty-room">
      <Stack gap="md" align="center" className="studio-empty">
        <Text as="h2" variant="title">
          Connect an image model
        </Text>
        <Text variant="body" tone="muted">
          Image Studio and the agents' image tool share one account.
        </Text>
        {accounts.length === 0 ? (
          <Text variant="body" tone="muted">
            This build offers no image provider.
          </Text>
        ) : (
          <Cluster justify="center">
            {accounts.map((a) => (
              <Button
                key={a.id}
                {...openPane.link(
                  accountPane,
                  { accountId: a.accountId },
                  { mode: "root" },
                )}
              >
                Connect {a.label}
              </Button>
            ))}
          </Cluster>
        )}
        <Text variant="caption" tone="faint">
          Kept in Settings → Accounts
        </Text>
      </Stack>
    </Center>
  );
}
