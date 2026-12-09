import { describe, expect, test } from "bun:test";
import { GoogleServiceDisabledError } from "@plugins/integrations/plugins/google-api/core";
import {
  addContactPhotos,
  addDirectoryPeople,
  type DirectoryEntry,
  OTHER_CONTACTS_PARAMS,
  peoplePageUrl,
  personPhoto,
  photoUrlAtSize,
  readContactsIndex,
} from "./people";

describe("personPhoto", () => {
  test("Google's lettered default is no photo", () => {
    expect(
      personPhoto({ photos: [{ url: "https://lh3/x=s100", default: true }] }),
    ).toBeNull();
    expect(personPhoto({})).toBeNull();
  });

  test("the primary own photo first", () => {
    expect(
      personPhoto({
        photos: [
          { url: "https://lh3/a" },
          { url: "https://lh3/b", metadata: { primary: true } },
          { url: "https://lh3/c", default: true, metadata: { primary: true } },
        ],
      }),
    ).toBe("https://lh3/b");
  });
});

describe("addContactPhotos", () => {
  test("every address of a person with a photo, lowercased; the first person's photo wins", () => {
    const index = new Map<string, string>();
    addContactPhotos(index, [
      {
        emailAddresses: [
          { value: "Ana@Example.com" },
          { value: "ana@work.io" },
        ],
        photos: [{ url: "https://lh3/ana" }],
      },
      { emailAddresses: [{ value: "bo@x.com" }] },
      {
        emailAddresses: [{ value: "x" }],
        photos: [{ url: "https://lh3/x" }],
      },
    ]);
    addContactPhotos(index, [
      {
        emailAddresses: [{ value: "ana@example.com" }],
        photos: [{ url: "https://lh3/other" }],
      },
    ]);
    expect([...index]).toEqual([
      ["ana@example.com", "https://lh3/ana"],
      ["ana@work.io", "https://lh3/ana"],
    ]);
  });
});

describe("photoUrlAtSize", () => {
  test("rewrites Google's size suffix, keeping its options", () => {
    expect(
      photoUrlAtSize("https://lh3.googleusercontent.com/a/X=s100", 96),
    ).toBe("https://lh3.googleusercontent.com/a/X=s96");
    expect(
      photoUrlAtSize("https://lh3.googleusercontent.com/cm/Y=s100-p-k", 96),
    ).toBe("https://lh3.googleusercontent.com/cm/Y=s96-p-k");
    expect(photoUrlAtSize("https://example.com/photo.jpg", 96)).toBe(
      "https://example.com/photo.jpg",
    );
  });
});

describe("peoplePageUrl", () => {
  test("otherContacts asks for both sources, each its own param", () => {
    const url = new URL(
      peoplePageUrl("otherContacts", OTHER_CONTACTS_PARAMS, "tok"),
    );
    expect(url.pathname).toBe("/v1/otherContacts");
    expect(url.searchParams.getAll("sources")).toEqual([
      "READ_SOURCE_TYPE_CONTACT",
      "READ_SOURCE_TYPE_PROFILE",
    ]);
    expect(url.searchParams.get("readMask")).toBe(
      "names,emailAddresses,photos",
    );
    expect(url.searchParams.get("pageSize")).toBe("1000");
    expect(url.searchParams.get("pageToken")).toBe("tok");
  });

  test("no page token on the first page", () => {
    const url = new URL(peoplePageUrl("people/me/connections", {}, undefined));
    expect(url.searchParams.has("pageToken")).toBe(false);
  });
});

describe("readContactsIndex", () => {
  const MESSAGE =
    "People API has not been used in project 557239862955 before or it is disabled. Enable it by visiting https://console.developers.google.com/apis/api/people.googleapis.com/overview?project=557239862955 then retry.";
  /** People's answer on main from 12-06 20:47 UTC (report-1796590065-w66h7m). */
  const serviceDisabled = () =>
    new Response(
      JSON.stringify({
        error: {
          code: 403,
          message: MESSAGE,
          status: "PERMISSION_DENIED",
          details: [
            {
              "@type": "type.googleapis.com/google.rpc.ErrorInfo",
              reason: "SERVICE_DISABLED",
              domain: "googleapis.com",
              metadata: {
                service: "people.googleapis.com",
                serviceTitle: "People API",
                consumer: "projects/557239862955",
                containerInfo: "557239862955",
                activationUrl:
                  "https://console.developers.google.com/apis/api/people.googleapis.com/overview?project=557239862955",
              },
            },
          ],
          errors: [{ reason: "accessNotConfigured", domain: "usageLimits" }],
        },
      }),
      { status: 403 },
    );

  test("the People API turned off is the typed setup outcome, naming the API and its link", async () => {
    let calls = 0;
    const err = await readContactsIndex("t", async () => {
      calls++;
      return serviceDisabled();
    }).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).toBeInstanceOf(GoogleServiceDisabledError);
    expect((err as GoogleServiceDisabledError).disabled).toEqual({
      service: "people.googleapis.com",
      title: "People API",
      project: "557239862955",
      activationUrl:
        "https://console.developers.google.com/apis/api/people.googleapis.com/overview?project=557239862955",
    });
    // Stopped at the first page: nothing past it is asked.
    expect(calls).toBe(1);
  });

  test("any other refusal throws a plain error with Google's reason", async () => {
    const err = await readContactsIndex(
      "t",
      async () =>
        new Response(
          JSON.stringify({ error: { message: "boom", status: "INTERNAL" } }),
          { status: 500 },
        ),
    ).then(
      () => null,
      (e: unknown) => e,
    );
    expect(err).not.toBeInstanceOf(GoogleServiceDisabledError);
    expect((err as Error).message).toBe(
      "People API people/me/connections answered 500 (INTERNAL): boom",
    );
  });
});

describe("addDirectoryPeople", () => {
  test("every address, photo or not, with the primary name; a saved contact's card wins", () => {
    const dir = new Map<string, DirectoryEntry>();
    addDirectoryPeople(
      dir,
      [
        {
          names: [
            { displayName: "Ann" },
            { displayName: "Ana Diaz", metadata: { primary: true } },
          ],
          emailAddresses: [{ value: "Ana@X.test" }, { value: "a2@x.test" }],
        },
        { emailAddresses: [{ value: "nameless@x.test" }, { value: "nope" }] },
      ],
      true,
    );
    addDirectoryPeople(
      dir,
      [
        {
          names: [{ displayName: "Other Ana" }],
          emailAddresses: [{ value: "ana@x.test" }],
        },
      ],
      false,
    );
    expect(Object.fromEntries(dir)).toEqual({
      "ana@x.test": { name: "Ana Diaz", saved: true },
      "a2@x.test": { name: "Ana Diaz", saved: true },
      "nameless@x.test": { name: null, saved: true },
    });
  });
});
