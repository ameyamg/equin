import { beforeEach, expect, test } from "bun:test";
import { ZodError } from "zod";
import { searchText } from "./search-text";
import type { PlacesClient, PlacesSku } from "../../core";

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

// A fetch mock's JSON body (not a handler response — handlers return objects from implement()).
const jsonBody = (body: unknown) =>
  new Response(JSON.stringify(body), {
    headers: { "content-type": "application/json" },
  });

beforeEach(() => {
  sent.length = 0;
});

test("posts the query, field mask and location bias; maps the hits", async () => {
  answer = () =>
    jsonBody({
      places: [
        {
          id: "ChIJ1",
          displayName: { text: "Lithium Café" },
          location: { latitude: 48.86, longitude: 2.4 },
          types: ["cafe", "establishment"],
          formattedAddress: "6 Rue Saint-Blaise, 75020 Paris",
          businessStatus: "OPERATIONAL",
          viewport: {
            low: { latitude: 48.85, longitude: 2.39 },
            high: { latitude: 48.87, longitude: 2.41 },
          },
        },
      ],
    });
  const hits = await searchText(client, "Lithium Café, 6 Rue Saint-Blaise", {
    bias: { kind: "circle", lat: 48.8597, lng: 2.4046, radiusM: 250 },
    languageCode: "fr",
  });
  expect(hits).toEqual([
    {
      placeId: "ChIJ1",
      name: "Lithium Café",
      lat: 48.86,
      lng: 2.4,
      types: ["cafe", "establishment"],
      address: "6 Rue Saint-Blaise, 75020 Paris",
      businessStatus: "OPERATIONAL",
      viewport: {
        low: { lat: 48.85, lng: 2.39 },
        high: { lat: 48.87, lng: 2.41 },
      },
    },
  ]);

  const { request } = sent[0]!;
  expect(request.url).toBe(
    "https://places.googleapis.com/v1/places:searchText",
  );
  expect(request.headers.get("X-Goog-FieldMask")).toBe(
    "places.id,places.displayName,places.location,places.types,places.formattedAddress,places.viewport,places.businessStatus,places.primaryType,places.primaryTypeDisplayName",
  );
  expect(await request.json()).toEqual({
    textQuery: "Lithium Café, 6 Rue Saint-Blaise",
    pageSize: 5,
    languageCode: "fr",
    locationBias: {
      circle: { center: { latitude: 48.8597, longitude: 2.4046 }, radius: 250 },
    },
  });
  expect(sent.at(-1)?.sku).toBe("text-search-pro");
});

test("rich detail: a box bias, and the card facts mapped", async () => {
  answer = () =>
    jsonBody({
      places: [
        {
          id: "ChIJ2",
          displayName: { text: "Trois Fois Plus de Piment" },
          location: { latitude: 48.86, longitude: 2.35 },
          types: ["sichuan_restaurant", "restaurant"],
          formattedAddress: "184 Rue Saint-Martin, 75003 Paris",
          primaryType: "sichuan_restaurant",
          primaryTypeDisplayName: { text: "Sichuan restaurant" },
          rating: 4.5,
          userRatingCount: 3100,
          priceLevel: "PRICE_LEVEL_INEXPENSIVE",
          currentOpeningHours: {
            periods: [
              { open: { day: 1, hour: 12 }, close: { day: 1, hour: 23 } },
            ],
            weekdayDescriptions: ["Monday: 12:00 – 11:00 PM"],
          },
          utcOffsetMinutes: 120,
        },
      ],
    });
  const [hit] = await searchText(client, "sichuan", {
    detail: "rich",
    maxResults: 20,
    bias: {
      kind: "rectangle",
      low: { lat: 48.8, lng: 2.3 },
      high: { lat: 48.9, lng: 2.4 },
    },
  });
  expect(hit).toMatchObject({
    category: "Sichuan restaurant",
    primaryType: "sichuan_restaurant",
    rating: 4.5,
    ratingCount: 3100,
    priceLevel: 1,
    utcOffsetMinutes: 120,
    hours: {
      periods: [
        {
          open: { day: 1, hour: 12, minute: 0 },
          close: { day: 1, hour: 23, minute: 0 },
        },
      ],
    },
  });
  const { request } = sent[0]!;
  expect(await request.json()).toMatchObject({
    pageSize: 20,
    locationBias: {
      rectangle: {
        low: { latitude: 48.8, longitude: 2.3 },
        high: { latitude: 48.9, longitude: 2.4 },
      },
    },
  });
  expect(sent.at(-1)?.sku).toBe("text-search-enterprise");
});

test("no places is an empty list; a hit without a location throws", async () => {
  answer = () => jsonBody({});
  expect(await searchText(client, "nowhere")).toEqual([]);

  answer = () =>
    jsonBody({ places: [{ id: "x", displayName: { text: "X" } }] });
  // `expect(p).rejects` is typed void under bun:test: assert the rejection by hand.
  const outcome = await searchText(client, "x").then(
    () => "resolved",
    (err: unknown) => err,
  );
  expect(outcome).toBeInstanceOf(ZodError);
});
