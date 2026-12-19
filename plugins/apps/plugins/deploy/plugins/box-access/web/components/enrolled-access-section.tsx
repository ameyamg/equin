import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { RelativeTime } from "@plugins/primitives/plugins/relative-time/web";
import {
  StepCommand,
  StepNote,
} from "@plugins/primitives/plugins/setup-steps/web";
import type { Server } from "@plugins/apps/plugins/deploy/plugins/servers/web";
import { INSPECT_ACCOUNT } from "../../core";

/** One paragraph of the section: what it is about, then the words. */
function Part({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <Stack gap="xs">
      <Text as="span" variant="label">
        {title}
      </Text>
      {children}
    </Stack>
  );
}

/**
 * The header-right status of an enrolled server's Box access section: that
 * it is enrolled, readable while the card is shut.
 */
export function EnrolledAccessActions({ server }: { server: Server }) {
  if (server.boxEnrolledAt === null) return null;
  return <Badge variant="success">Enrolled</Badge>;
}

/**
 * How a machine enrolled for box access (`./equin box enroll`) is reached, in
 * place of the SSH key panel it must not offer: it holds no deploy key by
 * design (that key is a standing root login), agents read it as
 * `equin-inspect` and change it only as root inside a window the user
 * approves with Touch ID, and re-enrolling is the user's own command.
 */
export function EnrolledAccessSection({ server }: { server: Server }) {
  const enrolledAt = server.boxEnrolledAt;
  if (enrolledAt === null) return null;
  return (
    <Stack gap="md">
      <StepNote>
        Enrolled <RelativeTime date={enrolledAt} /> with{" "}
        <Text as="code" variant="caption">
          ./equin box enroll
        </Text>
        . It holds no deploy key, by design: equin has no standing login to this
        machine, so no key is generated or imported for it here.
      </StepNote>
      <Part title="Read-only">
        <StepNote>
          Agents run read-only commands as {INSPECT_ACCOUNT}, each in a sandbox
          with no network and recorded in the machine&apos;s own journal (Agent
          access lists them).
        </StepNote>
        <StepCommand
          text={`./equin box run --server ${server.name} '<command>'`}
          title="Copy command"
        />
      </Part>
      <Part title="Root">
        <StepNote>
          Only inside a window you approve with Touch ID, each time it is asked
          for. It closes on its own; without one, root&apos;s key runs nothing.
        </StepNote>
      </Part>
      <Part title="Re-enroll">
        <StepNote>
          To install box access again (a newer gate, or after the machine was
          reinstalled), run this in your own terminal, from main&apos;s
          checkout. ssh and sudo ask for your passphrase and password
          themselves:
        </StepNote>
        <StepCommand
          text={`./equin box enroll ${server.name} --user ${server.sshUser}`}
          title="Copy enroll command"
        />
        <StepNote>
          An agent can re-run the same install inside a root window you
          approved, with{" "}
          <Text as="code" variant="caption">
            ./equin box enroll {server.name}
          </Text>
          .
        </StepNote>
      </Part>
    </Stack>
  );
}
