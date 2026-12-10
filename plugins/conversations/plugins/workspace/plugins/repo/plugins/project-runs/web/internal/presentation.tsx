import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";
import { FieldPresentation } from "@plugins/network/plugins/live/web";
import { projectRunArm } from "../../core";

function ShortSha({ sha }: { sha: string }) {
  return (
    <Badge variant="muted" mono tooltip={sha}>
      {sha.slice(0, 8)}
    </Badge>
  );
}

/**
 * How the project arm's fields present in every list of the runs union. The
 * label already says `<project> · <command>`, so the project, command and who
 * asked stay groupable and one click away in Properties; the commit a land
 * landed is the one shown by default.
 */
export const projectRunPresentation = FieldPresentation.Register({
  owner: projectRunArm,
  fields: {
    projectId: { groupable: true, visible: false, width: "8rem" },
    command: { groupable: true, visible: false, width: "7rem" },
    commandLine: { visible: false, width: "14rem" },
    purpose: { groupable: true, visible: false, width: "6rem" },
    status: { groupable: true, visible: false, width: "6rem" },
    exitCode: { visible: false, width: "5rem" },
    headSha: {
      cell: (sha) => <ShortSha sha={sha} />,
      visible: false,
      width: "8rem",
    },
    landedSha: {
      cell: (sha) => (sha === null ? null : <ShortSha sha={sha} />),
      width: "8rem",
    },
    attemptId: { visible: false, width: "10rem" },
    conversationId: { visible: false, width: "10rem" },
  },
});
