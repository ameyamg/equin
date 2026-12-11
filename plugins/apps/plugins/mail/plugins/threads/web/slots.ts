import type { ComponentType } from "react";
import {
  defineDataViewSources,
  defineItemActions,
} from "@plugins/primitives/plugins/data-view/web";
import {
  defineDispatchSlot,
  defineRenderSlot,
} from "@plugins/primitives/plugins/slot-render/web";
import {
  isParcelId,
  isTripId,
  labelOfBundle,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type { MailThreadRow } from "@plugins/apps/plugins/mail/plugins/cache/core";
import type { ThreadId } from "@plugins/apps/plugins/mail/plugins/provider/core";
import type { MailboxesState } from "./internal/mailboxes";
import type { FieldOptionsResult } from "@plugins/primitives/plugins/data-view/core";
import type { Activation } from "@plugins/primitives/plugins/link-gesture/core";

/** The thread list's row actions (the hover cluster): triage. */
export const ThreadItemActions = defineItemActions<MailThreadRow>();

/** What the Mail surface hands each of its sources. */
export interface MailHostProps {
  /** The account's mailboxes (labels, roles, counts), as the sidebar reads them. */
  mailboxes: MailboxesState;
  /** The labels as the `mailboxes` field's options (a tag forest). */
  labelOptions: FieldOptionsResult;
  /** The active view's id (a built-in's, a label's, one of the user's). */
  activeViewId: string;
  /** The thread open in the reader beside the list, if any. */
  openThreadId: ThreadId | undefined;
  /** A thread opened in the reader beside the list: a link (⌘-click: a tab). */
  threadLink: (threadId: string) => Activation;
  /** Mail sorting is on: the Inbox folds into bundles. */
  sorting: boolean;
  /**
   * Switch the surface to another of its views (a bundle row's "Open as a
   * view"); `rowId`: the row that view opens and scrolls to (a trip's "Open
   * in Trips"), handed to its source as {@link openRowId}.
   */
  openView: (viewId: string, rowId?: string) => void;
  /**
   * The row the last move into this view asked to show (`openView`'s
   * `rowId`, carried in the address): a source with row details opens it
   * (data-view list's `openRowId`). Undefined: none.
   */
  openRowId: string | undefined;
}

/**
 * The Mail surface's sources — one view list in the sidebar over them: the
 * threads (`threads`: every view naming no source, the built-ins, the
 * labels, the user's own) and any other list of the same mail (Upcoming).
 */
export const MailSources = defineDataViewSources<MailHostProps>();

/** What kind of value an Inbox fold row stands for: a trip, a parcel, a bundled label, a built-in bundle. */
export type MailFoldKind = "trip" | "parcel" | "label" | "bundle";

export function mailFoldKind(value: string): MailFoldKind {
  if (isTripId(value)) return "trip";
  if (isParcelId(value)) return "parcel";
  if (labelOfBundle(value) !== null) return "label";
  return "bundle";
}

/** What an open Inbox fold row's own body is handed: its value and the surface. */
export interface MailFoldBodyProps {
  /** The fold value (`t:<id>`, `p:<id>`, `l:<id>`, a bundle id). */
  value: string;
  host: MailHostProps;
}

/**
 * What an open Inbox fold row opens onto instead of the mail folded under
 * it, by the value's kind (a trip: its itinerary and every mail of it). No
 * contribution for a kind: the row opens onto its mail, as a bundle does —
 * the list asks `useMatch` first and never draws a fallback.
 */
export const MailFoldBody = defineDispatchSlot<MailFoldBodyProps, MailFoldKind>(
  {
    key: (p) => mailFoldKind(p.value),
  },
);

/** Where the reader draws its notes: the open thread, and how to move from it. */
export interface MailReaderNoteProps {
  threadId: string;
  /** Another thread, opened in the reader (⌘-click: a tab). */
  threadLink: (threadId: string) => Activation;
  /** Switch Mail's list to one of its views, opening `rowId` there. */
  openView: (viewId: string, rowId?: string) => void;
}

/** One reader note: a component drawn under the thread's fact card. */
export interface MailReaderNoteContribution {
  component: ComponentType<MailReaderNoteProps>;
}

/**
 * What the reader says of the open thread beyond its fact card, under it:
 * a note per contribution, each drawing nothing when it has nothing to say
 * (a trip's mail: which trip, Whole trip ›).
 */
export const MailReaderNotes = defineRenderSlot<MailReaderNoteContribution>();
