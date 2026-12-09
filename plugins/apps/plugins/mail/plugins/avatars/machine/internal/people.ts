import { z } from "zod";
import { awakeTimeoutSignal } from "@plugins/packages/plugins/deadline/core";
import {
  GoogleServiceDisabledError,
  readGoogleApiError,
} from "@plugins/integrations/plugins/google-api/core";
import { mailAvatarKey } from "../../core";

/**
 * Google's People API, read: the user's contacts (`people/me/connections`)
 * and other contacts (`otherContacts` — people they wrote to), as one index
 * of address → photo URL. Every body is zod-parsed at the fetch boundary.
 */
const PEOPLE_API = "https://people.googleapis.com/v1";
/** The People API's service id, as Google names it when it is turned off. */
export const PEOPLE_SERVICE = "people.googleapis.com";
/** The API's largest page for both lists. */
const PAGE_SIZE = 1000;
/**
 * The most pages one list is read to: 100,000 people. Past it the sync
 * throws — an account with more is not one this index was sized for.
 */
const MAX_PAGES = 100;

const PersonSchema = z.object({
  names: z
    .array(
      z.object({
        displayName: z.string().optional(),
        metadata: z.object({ primary: z.boolean().optional() }).optional(),
      }),
    )
    .optional(),
  emailAddresses: z
    .array(
      z.object({
        value: z.string().optional(),
        metadata: z.object({ primary: z.boolean().optional() }).optional(),
      }),
    )
    .optional(),
  photos: z
    .array(
      z.object({
        url: z.string(),
        default: z.boolean().optional(),
        metadata: z.object({ primary: z.boolean().optional() }).optional(),
      }),
    )
    .optional(),
});
export type Person = z.infer<typeof PersonSchema>;

const ConnectionsPageSchema = z.object({
  connections: z.array(PersonSchema).optional(),
  nextPageToken: z.string().optional(),
});
const OtherContactsPageSchema = z.object({
  otherContacts: z.array(PersonSchema).optional(),
  nextPageToken: z.string().optional(),
});

/** The People API refused the token (401): the caller asks for a fresh one. */
export class PeopleUnauthorizedError extends Error {
  constructor(readonly token: string) {
    super("the People API refused the access token (401)");
    this.name = "PeopleUnauthorizedError";
  }
}

/**
 * The person's own photo: a non-default one, the primary first. Google's
 * lettered placeholder (`default: true`) is no picture.
 */
export function personPhoto(person: Person): string | null {
  const own = (person.photos ?? []).filter((p) => p.default !== true);
  const primary = own.find((p) => p.metadata?.primary === true);
  return (primary ?? own[0])?.url ?? null;
}

/** The person's name as Google displays it: the primary one first; null when they have none. */
export function personName(person: Person): string | null {
  const names = (person.names ?? []).filter(
    (n) => n.displayName !== undefined && n.displayName.trim() !== "",
  );
  const primary = names.find((n) => n.metadata?.primary === true);
  return (primary ?? names[0])?.displayName?.trim() ?? null;
}

/** One address of the user's People directory: the person's name, and whether they are a saved contact (else an other contact — someone the user wrote to). */
export type DirectoryEntry = { name: string | null; saved: boolean };

/**
 * Adds every address of each person to `directory` (address key → entry),
 * photo or not. An address already in it keeps its entry: the caller adds
 * contacts before other contacts, so a saved contact's card wins.
 */
export function addDirectoryPeople(
  directory: Map<string, DirectoryEntry>,
  people: readonly Person[],
  saved: boolean,
): void {
  for (const person of people) {
    const name = personName(person);
    for (const email of person.emailAddresses ?? []) {
      if (email.value === undefined || !email.value.includes("@")) continue;
      const key = mailAvatarKey(email.value);
      if (!directory.has(key)) directory.set(key, { name, saved });
    }
  }
}

/**
 * Adds each person's addresses with their photo to `index` (address key →
 * URL). An address already in it keeps its photo: the caller adds contacts
 * before other contacts, so a contact's own card wins.
 */
export function addContactPhotos(
  index: Map<string, string>,
  people: readonly Person[],
): void {
  for (const person of people) {
    const url = personPhoto(person);
    if (url === null) continue;
    for (const email of person.emailAddresses ?? []) {
      if (email.value === undefined || !email.value.includes("@")) continue;
      const key = mailAvatarKey(email.value);
      if (!index.has(key)) index.set(key, url);
    }
  }
}

/**
 * A Google photo URL asking for a `px`-pixel square: Google sizes its photo
 * URLs by an `=s<n>` suffix (with optional `-c`-style options after it). A URL
 * with no such suffix is left as it is.
 */
export function photoUrlAtSize(url: string, px: number): string {
  return url.replace(/=s\d+((?:-[a-z0-9]+)*)$/i, `=s${px}$1`);
}

/**
 * otherContacts' query: by default it returns contact-source fields only, so a
 * person the user wrote to carries no profile photo; asking for the PROFILE
 * source too gives it. The API takes `sources` repeated, never comma-joined.
 */
export const OTHER_CONTACTS_PARAMS: PeopleParams = {
  readMask: "names,emailAddresses,photos",
  sources: ["READ_SOURCE_TYPE_CONTACT", "READ_SOURCE_TYPE_PROFILE"],
};

/** A People list's query: a value list is sent as one repeated param per item. */
export type PeopleParams = Readonly<Record<string, string | readonly string[]>>;

/** The URL of one page of a People list. */
export function peoplePageUrl(
  path: string,
  params: PeopleParams,
  pageToken: string | undefined,
): string {
  const query = new URLSearchParams();
  for (const [name, value] of Object.entries(params))
    for (const one of typeof value === "string" ? [value] : value)
      query.append(name, one);
  query.set("pageSize", String(PAGE_SIZE));
  if (pageToken !== undefined) query.set("pageToken", pageToken);
  return `${PEOPLE_API}/${path}?${query}`;
}

/** How a page is fetched; tests answer through it. */
export type FetchPage = (url: string, init: RequestInit) => Promise<Response>;

/**
 * What one People read gives: `photos` (address key → the photo URL, only
 * people with a photo of their own) and `directory` (every address, with
 * its person's name — compose's recipient suggestions).
 */
export type ContactsIndex = {
  photos: Map<string, string>;
  directory: Map<string, DirectoryEntry>;
};

/**
 * The whole People index: contacts first, then other contacts. The API
 * turned off in the OAuth client's project throws
 * `GoogleServiceDisabledError` — a setup, never retried.
 */
export async function readContactsIndex(
  token: string,
  fetchPage: FetchPage = fetch,
): Promise<ContactsIndex> {
  const index = new Map<string, string>();
  const directory = new Map<string, DirectoryEntry>();
  const contacts = await readAllPages(
      fetchPage,
      token,
      "people/me/connections",
    { personFields: "names,emailAddresses,photos" },
      (body) => {
        const page = ConnectionsPageSchema.parse(body);
        return { people: page.connections ?? [], next: page.nextPageToken };
    },
  );
  addContactPhotos(index, contacts);
  addDirectoryPeople(directory, contacts, true);
  const others = await readAllPages(
      fetchPage,
      token,
      "otherContacts",
      OTHER_CONTACTS_PARAMS,
      (body) => {
        const page = OtherContactsPageSchema.parse(body);
        return { people: page.otherContacts ?? [], next: page.nextPageToken };
    },
  );
  addContactPhotos(index, others);
  addDirectoryPeople(directory, others, false);
  return { photos: index, directory };
}

async function readAllPages(
  fetchPage: FetchPage,
  token: string,
  path: string,
  params: PeopleParams,
  parse: (body: unknown) => { people: Person[]; next: string | undefined },
): Promise<Person[]> {
  const people: Person[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchPage(peoplePageUrl(path, params, pageToken), {
      headers: { authorization: `Bearer ${token}` },
      signal: awakeTimeoutSignal(30_000),
    });
    if (res.status === 401) throw new PeopleUnauthorizedError(token);
    if (!res.ok) {
      const refusal = readGoogleApiError(res.status, await res.text());
      if (refusal.serviceDisabled !== null)
        throw new GoogleServiceDisabledError(
          `People API ${path}`,
          refusal.serviceDisabled,
        );
      throw new Error(
        `People API ${path} answered ${res.status}${refusal.reason ? ` (${refusal.reason})` : ""}: ${refusal.message}`,
      );
    }
    const { people: more, next } = parse(await res.json());
    people.push(...more);
    if (next === undefined) return people;
    pageToken = next;
  }
  throw new Error(
    `People API ${path}: more than ${MAX_PAGES} pages of ${PAGE_SIZE} people`,
  );
}
