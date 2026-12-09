import type { MandatePushPolicy } from "@plugins/conversations/plugins/conversation-view/plugins/push-and-exit/plugins/capabilities/core";

/**
 * Why `land` refuses under the conversation's push policy (its mandate's
 * `push.policy` grant; `null`: no mandate covers it), or `null` when it may
 * land. Only `never` refuses: the other policies say WHEN to land (their
 * Mandate line), which only the agent's judgement can tell — `never` is the
 * one a tool can hold.
 */
export function landPolicyRefusal(
  policy: MandatePushPolicy | null,
): string | null {
  return policy === "never"
    ? "your push policy is Never — this task's work is not landed by its agent. Stop here and raise a flag (`flag_raise`) so a person reviews your checkout: say what changed and why."
    : null;
}
