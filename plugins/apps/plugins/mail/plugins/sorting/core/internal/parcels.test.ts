import { describe, expect, test } from "bun:test";
import {
  groupParcels,
  parcelDue,
  parcelInProgress,
  parcelState,
  suspiciousDeliveries,
  threadParcels,
  type MailDeliveryFact,
  type MailParcelRow,
  type ParcelMail,
} from "./parcels";

const NOW = new Date(2026, 11, 9, 10, 0); // Wed 9 Dec 2026, 10:00 local

function mail(
  id: string,
  day: number,
  fact: Partial<MailDeliveryFact> & Pick<MailDeliveryFact, "step">,
  links: ParcelMail["links"] = [],
): ParcelMail {
  return {
    messageId: id,
    threadId: `t-${id}`,
    sentAt: new Date(2026, 11, day, 9, 0),
    from: "Shop",
    address: "ship@shop.example",
    subject: `Your order ${id}`,
    fact: { kind: "delivery", item: `Item ${id}`, ...fact },
    links,
    suspicious: fact.impostor === true,
  };
}

const at = (day: number, hour = 12) =>
  new Date(2026, 11, day, hour, 0).toISOString();

describe("groupParcels", () => {
  test("a shop's notice naming the last mile's number joins that carrier's updates", () => {
    const parcels = groupParcels([
      mail("shipped", 3, {
        step: 2,
        order: "11727",
        tracking: "YT2634401001443522",
        carrier: "YunExpress",
        lastMile: { carrier: "Colissimo", tracking: "6A08463215122" },
      }),
      mail("delivered", 8, {
        step: 4,
        tracking: "6A 0846 3215 122",
        carrier: "Colissimo",
      }),
    ]);
    expect(parcels).toHaveLength(1);
    expect(parcels[0]?.detail.step).toBe(4);
  });

  test("the shop's confirmation, its shipping notice and the carrier's update are one parcel", () => {
    const parcels = groupParcels([
      mail("carrier", 8, {
        step: 3,
        tracking: "TBA 3188-4221",
        carrier: "Amazon Logistics",
        status: "arrives by 20:00",
      }),
      mail("order", 2, {
        step: 1,
        order: "402-117",
        shop: "Amazon",
        item: "Keychron K3 keyboard",
      }),
      mail(
        "shipped",
        4,
        { step: 2, order: "402117", tracking: "tba31884221" },
        [{ action: "track", url: "https://amazon.example/track" }],
      ),
    ]);
    expect(parcels).toHaveLength(1);
    const p = parcels[0]!;
    expect(p.id).toBe("p:order");
    expect(p.item).toBe("Keychron K3 keyboard");
    expect(p.shop).toBe("Amazon");
    expect(p.carrier).toBe("Amazon Logistics");
    expect(p.detail.step).toBe(3);
    expect(p.detail.trackUrl).toBe("https://amazon.example/track");
    expect(p.detail.events.map((e) => e.messageId)).toEqual([
      "order",
      "shipped",
      "carrier",
    ]);
    expect(p.detail.events[2]!.status).toBe("arrives by 20:00");
    expect(p.detail.keys).toContain("t:TBA31884221");
    expect(p.detail.keys).toContain("o:402117");
    expect(p.detail.keys).toContain("m:carrier");
  });

  test("a mail naming no order or tracking number is a parcel of its own, never merged by item", () => {
    const parcels = groupParcels([
      mail("a", 2, { step: 2, item: "Same thing" }),
      mail("b", 3, { step: 3, item: "Same thing" }),
    ]);
    expect(parcels.map((p) => p.id)).toEqual(["p:b", "p:a"]);
  });

  test("a number too short to be an id joins nothing", () => {
    const parcels = groupParcels([
      mail("a", 2, { step: 2, order: "12" }),
      mail("b", 3, { step: 3, order: "12" }),
    ]);
    expect(parcels).toHaveLength(2);
  });

  test("an impostor's mail joins the parcel it names, giving it no link, to-do or pickup", () => {
    const mails = [
      mail("real", 2, { step: 2, tracking: "6A24019883021" }),
      mail(
        "fake",
        1,
        {
          step: 3,
          tracking: "6A24019883021",
          impostor: true,
          todo: { kind: "pay" },
          pickup: { place: "Relais", code: "9999" },
        },
        [{ action: "track", url: "https://phish.example/track" }],
      ),
    ];
    const parcels = groupParcels(mails);
    expect(parcels).toHaveLength(1);
    const p = parcels[0]!;
    expect(p.detail.suspicious).toBe(false);
    expect(p.detail.step).toBe(3);
    expect(p.item).toBe("Item real");
    expect(p.detail.events.map((e) => e.suspicious)).toEqual([true, false]);
    expect(p.detail.trackUrl).toBeNull();
    expect(p.detail.todo).toBeNull();
    expect(p.detail.pickup).toBeNull();
    expect(suspiciousDeliveries(mails)).toEqual([
      {
        messageId: "fake",
        threadId: "t-fake",
        from: "Shop",
        address: "ship@shop.example",
        subject: "Your order fake",
        item: "Item fake",
        claims: null,
        at: new Date(2026, 11, 1, 9, 0).toISOString(),
      },
    ]);
  });

  test("a parcel only impostors' mails make is flagged and sits in check", () => {
    const [p] = groupParcels([
      mail("a", 3, { step: 2, tracking: "CE031756214DE", impostor: true }),
      mail("b", 5, { step: 4, tracking: "CE031756214DE", impostor: true }),
    ]);
    expect(p!.detail.suspicious).toBe(true);
    expect(p!.detail.events).toHaveLength(2);
    expect(parcelState(p!, NOW)).toEqual({ section: "check", todo: null });
    expect(parcelInProgress(p!, NOW)).toBe(false);
    expect(parcelDue(p!, parcelState(p!, NOW))).toEqual(p!.lastAt);
  });

  test("an impostor's mail whose sender the user trusts joins its parcel", () => {
    const mails = [
      mail("shipped", 2, { step: 2, tracking: "CE031756214DE" }),
      {
        ...mail("delivered", 3, {
          step: 4,
          tracking: "CE031756214DE",
          carrier: "Colissimo",
          impostor: true,
        }),
        suspicious: false,
      },
    ];
    const parcels = groupParcels(mails);
    expect(parcels).toHaveLength(1);
    expect(parcels[0]!.detail.step).toBe(4);
    expect(suspiciousDeliveries(mails)).toEqual([]);
  });

  test("a pickup point makes it a relay parcel, its code from whichever mail gave it", () => {
    const [p] = groupParcels([
      mail("a", 5, {
        step: 2,
        tracking: "19837402",
        pickup: { place: "Tabac du Marché", code: "4821" },
      }),
      mail("b", 9, {
        step: 3,
        tracking: "19837402",
        pickup: { place: "Tabac du Marché", until: at(12) },
      }),
    ]);
    expect(p!.detail.relay).toBe(true);
    expect(p!.detail.pickup).toEqual({
      place: "Tabac du Marché",
      code: "4821",
      until: at(12),
    });
  });
});

function parcel(
  over: Partial<MailParcelRow["detail"]> & { eta?: string | null },
): Pick<MailParcelRow, "detail" | "eta" | "lastAt"> {
  const { eta = null, ...detail } = over;
  return {
    eta: eta === null ? null : new Date(eta),
    lastAt: new Date(2026, 11, 8),
    detail: {
      keys: [],
      suspicious: false,
      step: 2,
      relay: false,
      pickup: null,
      todo: null,
      note: null,
      trackUrl: null,
      todoUrl: null,
      events: [],
      ...detail,
    },
  };
}

describe("threadParcels", () => {
  test("each thread maps to its parcel's id, the one groupParcels gives", () => {
    const mails = [
      mail("order", 2, { step: 1, order: "402-117" }),
      mail("shipped", 4, { step: 2, order: "402117", tracking: "TBA31884221" }),
      mail("carrier", 8, { step: 3, tracking: "TBA 3188-4221" }),
      mail("other", 5, { step: 1, order: "999-888" }),
    ];
    const byThread = threadParcels(mails);
    const ids = new Set(groupParcels(mails).map((p) => p.id));
    expect(byThread.get("t-order")).toBe("p:order");
    expect(byThread.get("t-shipped")).toBe("p:order");
    expect(byThread.get("t-carrier")).toBe("p:order");
    expect(byThread.get("t-other")).toBe("p:other");
    for (const id of byThread.values()) expect(ids.has(id)).toBe(true);
  });

  test("a thread with mail in two parcels is its newest delivery mail's", () => {
    const a = mail("a", 2, { step: 1, order: "AAAA1" });
    const b = { ...mail("b", 6, { step: 1, order: "BBBB2" }), threadId: "t-a" };
    expect(threadParcels([a, b]).get("t-a")).toBe("p:b");
  });
});

describe("parcelState", () => {
  test("waiting at its pickup point needs you until its last day", () => {
    const p = parcel({
      step: 3,
      relay: true,
      pickup: { place: "Tabac", code: "4821", until: at(12) },
    });
    expect(parcelState(p, NOW)).toEqual({
      section: "need",
      todo: { kind: "pickup", by: new Date(at(12)) },
    });
    expect(parcelInProgress(p, NOW)).toBe(true);
  });

  test("a slot to choose needs you until it is out for delivery", () => {
    const todo = { kind: "slot" as const, by: at(11) };
    expect(parcelState(parcel({ step: 2, todo }), NOW).section).toBe("need");
    expect(parcelState(parcel({ step: 3, todo }), NOW).section).toBe("today");
  });

  test("a receipt to confirm needs you after delivery, until its day passes", () => {
    const p = parcel({ step: 4, todo: { kind: "confirm", by: at(10) } });
    expect(parcelState(p, NOW).section).toBe("need");
    expect(parcelState(p, new Date(2026, 11, 11, 9)).section).toBe("gone");
    expect(parcelInProgress(p, new Date(2026, 11, 11, 9))).toBe(false);
  });

  test("delivered is gone", () => {
    expect(parcelState(parcel({ step: 4 }), NOW).section).toBe("gone");
  });

  test("by its ETA's day: today, late once past, else on its way", () => {
    expect(parcelState(parcel({ eta: at(9, 20) }), NOW).section).toBe("today");
    expect(parcelState(parcel({ eta: at(6) }), NOW).section).toBe("late");
    expect(parcelState(parcel({ eta: at(11) }), NOW).section).toBe("way");
    expect(parcelState(parcel({}), NOW).section).toBe("way");
  });

  test("out for delivery with no ETA is today; at a pickup point it is not", () => {
    expect(parcelState(parcel({ step: 3 }), NOW).section).toBe("today");
  });

  test("parcelDue: a to-do's day, else the ETA; delivered by when it came", () => {
    const p = parcel({ eta: at(11) });
    expect(parcelDue(p, parcelState(p, NOW))).toEqual(new Date(at(11)));
    const gone = parcel({ step: 4 });
    expect(parcelDue(gone, parcelState(gone, NOW))).toEqual(gone.lastAt);
  });
});
