import { useCallback, useMemo, type ReactNode } from "react";
import { matchCodePath } from "@plugins/primitives/plugins/file-links/web";
import { LinkChip } from "@plugins/primitives/plugins/css/plugins/link-chip/web";
import {
  MarkdownEnhancementContext,
  useMarkdownEnhancement,
  type MarkdownEnhancement,
} from "@plugins/primitives/plugins/markdown/web";
import { useFileTarget } from "./use-file-target";

export function CodeEnhancer({ children }: { children: ReactNode }) {
  const fileTarget = useFileTarget();

  const inlineCode = useCallback(
    (text: string): ReactNode | null => {
      if (!fileTarget) return null;
      if (text.startsWith("http://") || text.startsWith("https://")) {
        return (
          <a
            className="text-caption text-primary-text rounded-sm bg-muted px-xs py-2xs font-mono underline hover:opacity-80"
            href={text}
            target="_blank"
            rel="noopener noreferrer"
          >
            {text}
          </a>
        );
      }
      const match = matchCodePath(text);
      if (!match) return null;
      return (
        <LinkChip
          mono
          activation={fileTarget(match.path, match.line)}
          className="text-info"
        >
          {match.line != null ? `${match.path}:${match.line}` : match.path}
        </LinkChip>
      );
    },
    [fileTarget],
  );

  const enhancement = useMemo((): MarkdownEnhancement | null => {
    if (!fileTarget) return null;
    return { inlineCode };
  }, [fileTarget, inlineCode]);

  const value = useMarkdownEnhancement(enhancement);
  return (
    <MarkdownEnhancementContext.Provider value={value}>
      {children}
    </MarkdownEnhancementContext.Provider>
  );
}
