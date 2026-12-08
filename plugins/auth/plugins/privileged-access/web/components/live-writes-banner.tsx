import type { ReactElement, ReactNode } from "react";
import { useLive } from "@plugins/network/plugins/live/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Pin } from "@plugins/primitives/plugins/css/plugins/pin/web";
import { ViewportOverlay } from "@plugins/primitives/plugins/css/plugins/viewport-overlay/web";
import { accountWindowsHere, type AccountWindow } from "../../core";

/**
 * The banner an agent checkout's app shows while the user let it write to one
 * of their real accounts (an open `account.write` window): which account,
 * until when, and how many writes went through. Nothing while none is open,
 * on main, on a host with no computer, or while the answer is not known yet; an answer that failed says
 * so (live writes may be on).
 */
export function LiveWritesBanner(): ReactElement | null {
  const read = useLive(accountWindowsHere);
  // Loading: not known yet. Unavailable: a host with no computer (the
  // website's in-browser demo), which has no real account to write to.
  if (read.status === "loading" || read.status === "unavailable") return null;
  if (read.status === "error")
    return (
      <Band tone="muted">
        Could not tell whether live writes to your real accounts are on in this
        copy: {read.error.message}
      </Band>
    );
  if (read.data.windows.length === 0) return null;
  return (
    <Band tone="warning">
      {read.data.windows.map((w: AccountWindow) => (
        <WindowLine key={w.grantId} window={w} />
      ))}
    </Band>
  );
}

function WindowLine({ window: w }: { window: AccountWindow }): ReactElement {
  const fmt = useDateFormatter();
  return (
    <Text as="span" variant="caption" data-testid="live-writes-window">
      Live writes to your real {w.providerId} account are ON in this copy until{" "}
      {fmt.time(new Date(w.expiresAt))} · {w.writes} write
      {w.writes === 1 ? "" : "s"} so far · {w.reason}
    </Text>
  );
}

function Band({
  tone,
  children,
}: {
  tone: "warning" | "muted";
  children: ReactNode;
}): ReactElement {
  return (
    <ViewportOverlay className="pointer-events-none">
      <Pin
        to="top"
        stretch
        role="status"
        data-testid="live-writes-banner"
        data-tone={tone}
        className={
          tone === "warning"
            ? "border-b border-warning/40 bg-warning/15 text-warning backdrop-blur"
            : "border-b border-border bg-muted text-muted-foreground"
        }
      >
        <Stack gap="2xs" align="center">
          {children}
        </Stack>
      </Pin>
    </ViewportOverlay>
  );
}
