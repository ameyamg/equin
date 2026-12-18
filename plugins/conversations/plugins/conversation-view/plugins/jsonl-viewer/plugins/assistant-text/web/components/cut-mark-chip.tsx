import { Badge } from "@plugins/primitives/plugins/css/plugins/badge/web";

/**
 * "heard to here": where the user cut in on a reply read aloud (voice mode) —
 * the words before it were heard, the faint ones after it never were.
 */
export function CutMarkChip(_: {
  content: string;
  attrs: Record<string, string>;
}) {
  return (
    <Badge
      variant="attention"
      contentEditable={false}
      data-read-aloud-cut=""
      tooltip="You cut in here: the rest was not read aloud"
    >
      heard to here
    </Badge>
  );
}
