import type { StopActivation } from "@plugins/primitives/plugins/dom/plugins/focus-group/core";
import { stopActivation } from "@plugins/primitives/plugins/dom/plugins/focus-group/web";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";

/**
 * A row activation as the host hands it to a view (sealed for the item's
 * focus stop, `DataViewRenderProps.rowActivation`), for a test that renders
 * a view directly with render props it builds itself.
 */
export function sealedRowActivation<TRow>(
  resolve: (row: TRow) => Activation | undefined,
): (row: TRow) => StopActivation | undefined {
  return (row) => {
    const activation = resolve(row);
    return activation === undefined ? undefined : stopActivation(activation);
  };
}
