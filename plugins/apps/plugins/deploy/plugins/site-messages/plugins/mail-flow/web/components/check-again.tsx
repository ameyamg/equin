import { useEndpointMutation } from "@plugins/infra/plugins/endpoints/web";
import { Button } from "@plugins/primitives/plugins/css/plugins/ui-kit/web";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Cluster } from "@plugins/primitives/plugins/css/plugins/cluster/web";
import { useDateFormatter } from "@plugins/fields/plugins/date/plugins/format/web";
import {
  checkSiteMailEndpoint,
  type CheckSiteMailAnswer,
  type SiteCheckAnswer,
} from "../../core";
import { useSiteMailHops } from "../internal/use-site-mail-hops";

/** Why one box did not send the check asked for, in words; null when it did. */
export function refusalOf(
  answer: SiteCheckAnswer,
  time: (iso: string) => string,
): string | null {
  switch (answer.kind) {
    case "started":
      return null;
    case "in-flight":
      return "The site is sending a mail check right now.";
    case "cooldown":
      return `A mail check went out under 2 min ago — ask again from ${time(answer.until)}.`;
    case "daily-cap":
      return `The site sent 24 mail checks today — ask again from ${time(answer.until)}.`;
    case "route-missing":
      return "The site runs a release from before Check again: deploy it again (Deploy → the site → Deploy), then ask.";
    case "not-found":
      return "The deployment is gone.";
    case "no-ssh-key":
      return "The site's server has no SSH key set up in Deploy.";
    case "link-not-installed":
      return "This computer's link to the site's server is not installed yet: deploy the site once (Deploy → the site → Deploy), then ask.";
    case "unverified":
      return "The site's server was never verified in Deploy.";
    case "ssh-failed":
      return `Couldn't reach the site's server: ${answer.message}`;
    case "request-failed":
      return `The site didn't answer (curl exit ${answer.exitCode ?? "?"}): ${answer.stderr}`;
    case "unreadable-answer":
      return `The site answered something unexpected: ${answer.detail}`;
  }
}

/** Every line the answer needs said (a started check says itself on the row). */
export function answerLines(
  answer: CheckSiteMailAnswer,
  time: (iso: string) => string,
): string[] {
  if (answer.kind === "no-site")
    return [
      "No deployed site has sent mail yet: only the routing was checked again.",
    ];
  const several = answer.sites.length > 1;
  return answer.sites.flatMap(({ deploymentId, answer: a }) => {
    const line = refusalOf(a, time);
    if (line === null) return [];
    return [several ? `${deploymentId}: ${line}` : line];
  });
}

/**
 * Check the whole path again now: the routing, and a new mail check from the
 * site — so a fix is confirmed in a minute, not at the next 4-hourly check.
 * While the asked check runs the row's steps pend and this waits with them;
 * a refusal (a check just sent, the daily cap, an older release) is said here.
 */
export function CheckAgain() {
  const { checking } = useSiteMailHops();
  const check = useEndpointMutation(checkSiteMailEndpoint);
  const fmt = useDateFormatter();
  const lines =
    check.data === undefined
      ? []
      : answerLines(check.data, (iso) => fmt.time(new Date(iso)));
  return (
    <Cluster gap="xs" align="center">
      <Button
        variant="outline"
        disabled={checking}
        loading={check.isPending}
        onClick={() => check.mutate({})}
      >
        {checking ? "Checking again…" : "Check again"}
      </Button>
      {lines.map((line) => (
        <Text key={line} as="p" variant="caption" tone="muted">
          {line}
        </Text>
      ))}
    </Cluster>
  );
}
