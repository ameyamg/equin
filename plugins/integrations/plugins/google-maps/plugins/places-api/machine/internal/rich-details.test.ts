import { beforeEach, expect, test } from "bun:test";
import { placeRichDetails } from "./rich-details";
import {
  RICH_DETAILS_MASKS,
  type PlacesClient,
  type PlacesSku,
} from "../../core";

/** Every request the client sent, with the SKU it was billed as. */
const sent: { request: Request; sku: PlacesSku }[] = [];
/** What the fake Places answers next. */
let answer: () => Response;
const client: PlacesClient = {
  apiKey: "KEY",
  send: (request, sku) => {
    sent.push({ request, sku });
    return Promise.resolve(answer());
  },
};

const jsonBody = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  sent.length = 0;
});

test("asks for the rich mask and maps photos, hours, price and the rest", async () => {
  answer = () =>
    jsonBody({
      photos: [
        {
          name: "places/ChIJ1/photos/AbC",
          widthPx: 4032,
          heightPx: 3024,
          authorAttributions: [
            { displayName: "Ana", uri: "https://maps.google.com/ana" },
          ],
        },
      ],
      // Google drops zero fields: Sunday is day 0, midnight hour 0.
      regularOpeningHours: {
        periods: [
          { open: { hour: 9 }, close: { day: 0, hour: 18, minute: 30 } },
        ],
        weekdayDescriptions: ["Sunday: 9:00 AM – 6:30 PM"],
      },
      utcOffsetMinutes: 120,
      rating: 4.6,
      userRatingCount: 182000,
      priceLevel: "PRICE_LEVEL_MODERATE",
      internationalPhoneNumber: "+33 1 30 83 78 00",
      websiteUri: "https://www.chateauversailles.fr/",
      editorialSummary: { text: "Opulent royal palace." },
    });
  const details = await placeRichDetails(client, "ChIJ1", "full");
  const { request } = sent[0]!;
  expect(request.url).toBe("https://places.googleapis.com/v1/places/ChIJ1");
  expect(request.headers.get("X-Goog-FieldMask")).toBe(RICH_DETAILS_MASKS.full);
  expect(sent.map((s) => s.sku)).toEqual([
    "place-details-enterprise-atmosphere",
  ]);
  expect(details).toEqual({
    photos: [
      {
        name: "places/ChIJ1/photos/AbC",
        widthPx: 4032,
        heightPx: 3024,
        authors: [{ name: "Ana", uri: "https://maps.google.com/ana" }],
      },
    ],
    hours: {
      periods: [
        {
          open: { day: 0, hour: 9, minute: 0 },
          close: { day: 0, hour: 18, minute: 30 },
        },
      ],
      weekdayDescriptions: ["Sunday: 9:00 AM – 6:30 PM"],
    },
    utcOffsetMinutes: 120,
    rating: 4.6,
    ratingCount: 182000,
    priceLevel: 2,
    phone: "+33 1 30 83 78 00",
    website: "https://www.chateauversailles.fr/",
    summary: "Opulent royal palace.",
  });
});

test("a place Google knows little about is photos: [] and nothing else", async () => {
  answer = () => jsonBody({ id: "ChIJ2" });
  expect(await placeRichDetails(client, "ChIJ2", "full")).toEqual({
    photos: [],
  });
});
