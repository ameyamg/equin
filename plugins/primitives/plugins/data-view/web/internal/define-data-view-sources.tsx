import type { IconRef } from "@plugins/ui/plugins/icons/core";
import type { ComponentType, ReactNode } from "react";
import {
  defineSlotFacade,
  type Contribution,
} from "@plugins/framework/plugins/web-sdk/core";
import {
  defineRenderSlot,
  type RenderSlot,
} from "@plugins/primitives/plugins/slot-render/web";
import type { LiveDataSource, SubItemsKind, ViewState } from "../../core";
import type { DataViewSourceBundle } from "./body-types";

/**
 * Props a contributed source component receives. The component owns its data
 * hooks (rows, live resources, fields, …) and hands the resulting bundle back
 * through `render` — the render-callback shape of `FieldExtensionProps`.
 */
export interface DataViewSourceProps<THostProps> {
  /** The host surface's own props, threaded verbatim to every source (ids,
   *  callbacks, selection — whatever the consumer's sources need). */
  hostProps: THostProps;
  /**
   * The active view's state (sort, filter, search, …). A source deriving its
   * rows in memory from a paged read hands it to `useLivePagesPaging`'s
   * `narrowBy`, so the read pages by the view's filter.
   */
  view: ViewState;
  /**
   * Hand the host this source's data bundle. **MUST always be called** — while
   * data is loading pass `{ rows: [], loading: true, … }`; never early-return
   * `null` instead (the toolbar/switcher chrome the host renders through this
   * callback would vanish with it).
   */
  render: <TRow>(bundle: DataViewSourceBundle<TRow>) => ReactNode;
}

/**
 * Any live source, whatever its row type — the bound a contribution's
 * declared source is generic over (`LiveDataSource` is invariant in its row,
 * so no `LiveDataSource<X>` bounds them all).
 */
export interface AnyLiveDataSource {
  readonly kind: "live";
  readonly collection: { readonly key: string };
}

/**
 * Props of a LIVE source's component: the source it declared, to hand to
 * `render({ source })` — as it is, or narrowed by host context
 * (`source.scoped({ where })` for a pane's subject, `awaitingScope` while that
 * subject loads). A bundle over another collection throws: the contribution's
 * id, its views and its per-view counts are all the declared collection's.
 */
export interface DataViewLiveSourceProps<
  THostProps,
  S extends AnyLiveDataSource = LiveDataSource<unknown>,
> extends DataViewSourceProps<THostProps> {
  source: S;
}

/** What every source contribution states, live or in memory. `views` is
 *  **static contribution metadata** (not part of the render-time bundle) on
 *  purpose: the view model must resolve *every* config row — switcher chips,
 *  a new view's type — before any source component mounts, and only the
 *  ACTIVE source ever mounts. Everything dynamic (rows, fields, rowKey, the
 *  actual `hierarchy` accessors, viewOptions, …) stays in the bundle. */
interface SourceMeta {
  /** The source's label — the view settings' Source field. */
  title: string;
  icon: IconRef;
  /** STATIC view-type whitelist: the types a view of this source may take. */
  views?: string[];
  /**
   * STATIC: which sub-items this source's rows have — `"attach"` when its
   * bundle passes `attach` — so its views' settings offer Sub-items before the
   * source mounts. A bundle disagreeing with it throws.
   */
  subItems?: SubItemsKind;
}

/**
 * A source over a live collection, declared FROM it: no `id` — the config
 * row's `source` key is the collection's key. So one collection is one source
 * on a surface (a second contribution over it is the same id, refused by the
 * switcher): another list of the same records is a VIEW with a filter over
 * it, never a second source. Its component receives `source`.
 */
export interface DataViewLiveSourceContribution<
  THostProps,
  S extends AnyLiveDataSource = LiveDataSource<unknown>,
> extends SourceMeta {
  source: S;
  id?: never;
  /**
   * The scope the component narrows `source` by, from the host's props —
   * declared here, as data, when the component renders `source.scoped({
   * where })`: what `viewCounts` counts each view over (nothing is mounted
   * to count). `null` while it is not known yet (no counts). A component
   * rendering a scope other than this one throws under `viewCounts`.
   */
  scope?: SourceScope<THostProps, S>;
  component: ComponentType<DataViewLiveSourceProps<THostProps, S>>;
}

/** `scope`'s type: the `where` the declared source's `scoped` takes. */
export type SourceScope<THostProps, S> = S extends {
  scoped(opts: { where: infer W }): unknown;
}
  ? (hostProps: THostProps) => W | null
  : never;

/**
 * A source of rows held in memory (no live collection to derive an id from):
 * `id` is the config row's `source` key (stable — renaming it orphans
 * authored rows).
 */
export interface DataViewMemorySourceContribution<
  THostProps,
> extends SourceMeta {
  id: string;
  source?: never;
  component: ComponentType<DataViewSourceProps<THostProps>>;
}

/** Either kind of source contribution, as a contributor writes it. */
export type DataViewSourceContributionInput<THostProps> =
  | DataViewLiveSourceContribution<THostProps, AnyLiveDataSource>
  | DataViewMemorySourceContribution<THostProps>;

/**
 * A live contribution's declared source, held in a class so the list catalog
 * records it as code (`list-catalog`'s `factOf`: a class instance is code):
 * a collection written out as data would be kilobytes of codec per source
 * shipped with every page.
 */
export class DeclaredLiveSource {
  constructor(
    readonly source: LiveDataSource<unknown>,
    private readonly scope: ((hostProps: unknown) => unknown) | null,
  ) {}
  /** The collection's key — the contribution's id. */
  get key(): string {
    return this.source.collection.key;
  }
  /**
   * The source the component renders for these host props, as declared —
   * `source`, or `source.scoped({ where: scope(hostProps) })`; `null` while
   * the declared scope is not known yet.
   */
  sourceFor(hostProps: unknown): LiveDataSource<unknown> | null {
    if (this.scope === null) return this.source;
    const where = this.scope(hostProps);
    if (where === null) return null;
    const scopable = this.source as LiveDataSource<unknown> & {
      scoped?: (opts: { where: unknown }) => LiveDataSource<unknown>;
    };
    if (scopable.scoped === undefined) {
      throw new Error(
        `defineDataViewSources: source "${this.key}" declares a \`scope\` but its source cannot be scoped`,
      );
    }
    return scopable.scoped({ where });
  }
}

/**
 * One source contribution as the slot holds it: its `id` resolved (the
 * collection key of a live one), its declared live source (`null` in memory).
 */
export interface DataViewSourceContribution<THostProps> extends SourceMeta {
  id: string;
  declared: DeclaredLiveSource | null;
  component: ComponentType<
    DataViewSourceProps<THostProps> & { source?: LiveDataSource<unknown> }
  >;
}

/**
 * The minted value. Like `FieldExtensions`, the surface the host reads (`id` +
 * `useContributions`) is ALREADY provided by `RenderSlot`; calling it takes a
 * live or an in-memory contribution — generic over the live one's declared
 * source, so its component is typed against exactly that source (its
 * `scoped`, its rows).
 */
export type DataViewSources<THostProps> = RenderSlot<
  DataViewSourceContribution<THostProps>,
  "items"
> & {
  <S extends AnyLiveDataSource>(
    contribution: DataViewLiveSourceContribution<THostProps, S>,
  ): Contribution;
  (contribution: DataViewMemorySourceContribution<THostProps>): Contribution;
};

/**
 * Mint a per-consumer data-view source slot. The returned value is **callable
 * for contributions** — `MySources({ source, title, icon, component })` over a
 * live collection, `MySources({ id, title, icon, component })` in memory.
 * Mirrors `defineItemActions` / `defineFieldExtensions`: disjoint host-prop
 * types per consumer → a factory, not a global slot.
 *
 * Pass the result to `<DataViewSwitcher sources={MySources} />`; the host builds
 * one `ViewSourceEntry` per contribution from the static metadata, resolves the
 * unified view model over ONE config file, and mounts only the active
 * instance's source component.
 */
export function defineDataViewSources<
  THostProps,
>(): DataViewSources<THostProps> {
  const slot = defineRenderSlot<DataViewSourceContribution<THostProps>>({
    docLabel: (p) => p.title,
    layout: "items",
  });
  const contribute = (
    input: DataViewSourceContributionInput<THostProps>,
  ): Contribution => {
    const { source, id, scope, ...meta } = input as {
      source?: LiveDataSource<unknown>;
      id?: string;
      scope?: (hostProps: unknown) => unknown;
    } & SourceMeta & {
        component: DataViewSourceContribution<THostProps>["component"];
      };
    if ((source === undefined) === (id === undefined)) {
      throw new Error(
        `defineDataViewSources: source "${meta.title}" must declare exactly one of \`source\` (a live collection — its id is the collection's key) or \`id\` (rows in memory)`,
      );
    }
    if (source === undefined && scope !== undefined) {
      throw new Error(
        `defineDataViewSources: source "${meta.title}" declares a \`scope\` but no live \`source\` to scope`,
      );
    }
    const declared =
      source === undefined
        ? null
        : new DeclaredLiveSource(source, scope ?? null);
    return slot({
      ...meta,
      id: declared === null ? id! : declared.key,
      declared,
    });
  };
  return defineSlotFacade(
    contribute,
    slot,
  ) as unknown as DataViewSources<THostProps>;
}
