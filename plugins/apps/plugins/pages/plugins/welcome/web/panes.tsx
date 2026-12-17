import { type ReactElement } from "react";
import {
  Pane,
  PaneChrome,
  defineRoute,
} from "@plugins/primitives/plugins/pane/web";
import { pagesApp } from "@plugins/apps/plugins/pages/plugins/shell/core";
import { Text } from "@plugins/primitives/plugins/css/plugins/text/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import { PagesWelcome } from "./slots";

export const pagesRootPane = Pane.define({
  title: "Pages",
  route: defineRoute({ id: "pages-root", segment: "" }),
  app: pagesApp,
  // The Pages app's index/landing pane — what bare `/pages` resolves to,
  // instead of the global agent-manager welcome pane. The page tree lives in
  // the sidebar slot, so this pane is the landing surface shown before a page
  // is opened — a quick-create + recent-pages launchpad rather than a bare
  // placeholder.
  appIndex: true,
  component: PagesRoot,
});

function PagesRoot(): ReactElement {
  // A page pane: the centred column and its insets are the Pages theme's page
  // values.
  return (
    <PaneChrome pane={pagesRootPane} layout="page" ownScroll>
      <Stack gap="2xl">
        <Text as="p" variant="body" tone="muted">
          Create a page or jump back into a recent one.
        </Text>
        <Stack gap="2xl">
          <PagesWelcome.Section.Render>
            {(s) => <s.component />}
          </PagesWelcome.Section.Render>
        </Stack>
      </Stack>
    </PaneChrome>
  );
}
