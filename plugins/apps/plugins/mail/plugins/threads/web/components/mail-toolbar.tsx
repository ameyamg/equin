import type { ReactNode } from "react";
import { rigidClass } from "@plugins/primitives/plugins/css/plugins/rigid/web";
import { dataViewGroup } from "@plugins/ui/plugins/tokens/plugins/data-view/core";
import type {
  ToolbarArrangement,
  ToolbarParts,
} from "@plugins/primitives/plugins/data-view/core";
import {
  DataViewFilterChips,
  ToolbarLine,
  useDataViewControls,
} from "@plugins/primitives/plugins/data-view/web";
import { Center } from "@plugins/primitives/plugins/css/plugins/center/web";
import { Fill } from "@plugins/primitives/plugins/css/plugins/fill/web";
import { Line } from "@plugins/primitives/plugins/css/plugins/line/web";
import { Stack } from "@plugins/primitives/plugins/css/plugins/spacing/web";
import {
  Button,
  cn,
  ControlSizeProvider,
  Separator,
} from "@plugins/primitives/plugins/css/plugins/ui-kit/web";

/**
 * The list's reading column: the DataView's `measure`, so the rows are drawn
 * in it; the toolbar centres the search box on the same column through
 * `--dv-measure`. The rows' bands pay the rail inside the column
 * (`rail-follow`, the chrome pad here), so the column is the prototype's
 * 860px day cards plus that rail on each side — and the toolbar's row pays
 * the same rail ({@link MAIL_ROW}), so the search box is exactly as wide as
 * the cards. The DataView's band pays the surface's inset around the whole
 * toolbar, so in a window narrower than the column the search box is one rail
 * narrower than the cards on each side (a follower inside a follower).
 */
export const MAIL_MEASURE = "calc(53.75rem + 2 * var(--chrome-pad-x))";

/** The toolbar's content on the body's column (`DataViewProps.measure`). */
const MAIL_COLUMN = "mx-auto w-full max-w-(--dv-measure)";

/** Inside the column, the rail the rows' bands pay. */
const MAIL_ROW = "rail-follow";

/**
 * Mail's toolbar: the search box over the list's column, the Filter and
 * Display (view settings) controls inside it after a divider; under it,
 * while a query is typed, where it searches ("All mail" / "In: <view>"), and
 * while the view is the user's own or edited (or a search narrows it), the
 * view's rules as chips with the view's Save / Discard.
 */
function MailToolbar({
  surfaceLead,
  search,
  query,
  searchScope,
  controls,
  foldedControls,
}: ToolbarParts): ReactNode {
  return (
    <Stack gap="none">
      {/* The floating action bar's line: it stays centred on the search line
          while the rules row grows under it. */}
      <ToolbarLine>
        <Line className="h-12">
          {/* The app sidebar's toggle, while the list is the surface's
              first column: the band is its top bar. */}
          {surfaceLead === null ? null : (
            <span className={rigidClass()}>{surfaceLead}</span>
          )}
          <div className={cn(MAIL_COLUMN, MAIL_ROW)}>
            <ControlSizeProvider size="sm">
              <Line className="@container/mail-search h-8.5 gap-smd rounded-lg border border-transparent bg-card pr-xs pl-md focus-border-within">
                <Fill className="h-full" data-mail-search>
                  {search}
                </Fill>
                <Center axis="horizontal" className="h-5 px-2xs">
                  <Separator orientation="vertical" className="bg-input" />
                </Center>
                <Line
                  className={cn("gap-2xs", "@max-[420px]/mail-search:hidden")}
                >
                  {controls}
                </Line>
                <Line className="@min-[420px]/mail-search:hidden">
                  {foldedControls}
                </Line>
              </Line>
            </ControlSizeProvider>
          </div>
        </Line>
      </ToolbarLine>
      <ViewRules query={query} searchScope={searchScope} />
    </Stack>
  );
}

/**
 * The active view's rules as chips — shown on the user's own views, and on a
 * built-in only once it is edited (its rules are what it IS, not something
 * to read every time) — with the working copy's Save / Discard. While a
 * query is typed, the search's scope leads the row; searching all mail, the
 * view's rules do not apply, so neither they nor Save / Discard are drawn.
 */
function ViewRules({
  query,
  searchScope,
}: {
  query: string;
  searchScope: ReactNode;
}): ReactNode {
  const { viewModel, activeViewId, searchScope: scope } = useDataViewControls();
  const active = viewModel.instances.find(
    (r) => r.instance.id === activeViewId,
  );
  const locked = active?.instance.locked === true;
  const dirty = viewModel.dirtyFor(activeViewId);
  const { drafts, setRenamingId } = viewModel;
  if (active === undefined) return null;
  const searchingEverywhere =
    searchScope !== null && scope?.scope === "everywhere";
  if (searchingEverywhere) {
    return <RulesRow>{searchScope}</RulesRow>;
  }
  if (locked && !dirty && query === "") return null;
  const saveAsNew = () => {
    if (drafts === null) return;
    setRenamingId(
      drafts.saveAsNew(activeViewId, { name: `${active.instance.name} copy` }),
    );
  };
  const actions =
    !dirty || drafts === null ? undefined : (
      <Line className="gap-xs">
        <Button variant="ghost" onClick={() => drafts.discard(activeViewId)}>
          Discard
        </Button>
        {locked ? (
          <Button onClick={saveAsNew}>Save as view</Button>
        ) : (
          <>
            <Button variant="ghost" onClick={saveAsNew}>
              Save as new
            </Button>
            <Button onClick={() => drafts.save(activeViewId)}>Save view</Button>
          </>
        )}
      </Line>
    );
  return (
    <RulesRow>
      {searchScope}
      <DataViewFilterChips actions={actions} />
    </RulesRow>
  );
}

/** The rules row's box: on the list's column, under the search line. */
function RulesRow({ children }: { children: ReactNode }): ReactNode {
  return (
    <div className={cn(MAIL_COLUMN, MAIL_ROW, "pb-xs")}>
      <Stack gap="xs" className="px-xs">
        {children}
      </Stack>
    </div>
  );
}

/** Mail's toolbar arrangement — `<DataView toolbar={mailToolbar}>`. */
export const mailToolbar: ToolbarArrangement = {
  id: "mail",
  forms: { search: "bare", controls: "ghost", creators: "round" },
  // The first day's header sits under the bar by the theme's runway.
  spaceBelow: `var(${dataViewGroup.vars.toolbarSpaceBelow})`,
  component: MailToolbar,
};
