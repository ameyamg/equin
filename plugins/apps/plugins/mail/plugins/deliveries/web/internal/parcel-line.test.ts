import { describe, expect, test } from "bun:test";
import {
  createDateFormatter,
  DEFAULT_DATE_FORMAT_PREFS,
} from "@plugins/fields/plugins/date/plugins/format/core/testing";
import {
  parcelState,
  type MailParcelRow,
} from "@plugins/apps/plugins/mail/plugins/sorting/core";
import { parcelLine, timelineOf } from "./parcel-line";

const fmt = createDateFormatter({ ...DEFAULT_DATE_FORMAT_PREFS, clock: "h23" });
const NOW = new Date(2026, 10, 30, 10, 0); // Mon 30 Nov 2026

function parcel(
  over: Partial<MailParcelRow["detail"]> & {
    eta?: Date | null;
    shop?: string | null;
    carrier?: string | null;
  },
): MailParcelRow {
  const {
    eta = null,
    shop = "Amazon",
    carrier = "Amazon Logistics",
    ...d
  } = over;
  const events = d.events ?? [
    {
      messageId: "m1",
      threadId: "t1",
      at: new Date(2026, 10, 30, 7, 40).toISOString(),
      step: d.step ?? 2,
      status: null,
      from: "Amazon",
      suspicious: false,
    },
  ];
  return {
    id: "p:m1",
    done: false,
    item: "Keychron K3 keyboard",
    shop,
    carrier,
    tracking: null,
    order: null,
    eta,
    lastAt: new Date(events[events.length - 1]!.at),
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
      ...d,
      events,
    },
  };
}

const line = (p: MailParcelRow) => parcelLine(p, parcelState(p, NOW), NOW, fmt);

describe("parcelLine", () => {
  test("out for delivery today: the current step pulses, due by its time", () => {
    const p = parcel({
      step: 3,
      eta: new Date(2026, 10, 30, 20, 0),
      events: [
        {
          messageId: "a",
          threadId: "t",
          at: new Date(2026, 10, 26).toISOString(),
          step: 1,
          status: null,
          from: null,
          suspicious: false,
        },
        {
          messageId: "b",
          threadId: "t",
          at: new Date(2026, 10, 28).toISOString(),
          step: 2,
          status: null,
          from: null,
          suspicious: false,
        },
        {
          messageId: "c",
          threadId: "t",
          at: new Date(2026, 10, 30, 7, 40).toISOString(),
          step: 3,
          status: "arrives by 20:00",
          from: null,
          suspicious: false,
        },
      ],
    });
    const l = line(p);
    expect(l.cells).toEqual(["on", "on", "now", "off"]);
    expect(l.eta).toBe("Today");
    expect(l.etaSub).toBe("by 20:00");
    expect(l.status).toBe("Out for delivery · 07:40");
    expect(l.sub).toBe("Amazon · Amazon Logistics · 3 mails");
    expect(l.lead).toEqual({ kind: "date", at: new Date(2026, 10, 30, 20, 0) });
  });

  test("at its pickup point: Pick up by its last day, at the place", () => {
    const l = line(
      parcel({
        step: 3,
        relay: true,
        pickup: {
          place: "Tabac du Marché, 12 rue de Charonne",
          code: "4821",
          until: new Date(2026, 11, 5).toISOString(),
        },
      }),
    );
    expect(l.eta).toBe("Pick up");
    expect(l.etaSub).toBe(
      `by ${fmt.date(new Date(2026, 11, 5), { weekday: "short", now: NOW })}`,
    );
    expect(l.status).toBe("At Tabac du Marché");
  });

  test("only suspicious mails: a warning glyph and Check sender, never an ETA", () => {
    const l = line(
      parcel({ suspicious: true, step: 3, eta: new Date(2026, 10, 30, 20) }),
    );
    expect(l.lead).toEqual({ kind: "suspicious" });
    expect(l.eta).toBe("Check sender");
  });

  test("running late: no bar pulse, days late and since the last news", () => {
    const l = line(
      parcel({
        step: 2,
        eta: new Date(2026, 10, 27),
        events: [
          {
            messageId: "a",
            threadId: "t",
            at: new Date(2026, 10, 20).toISOString(),
            step: 2,
            status: null,
            from: null,
            suspicious: false,
          },
        ],
      }),
    );
    expect(l.lead).toEqual({ kind: "late" });
    expect(l.cells).toEqual(["on", "on", "off", "off"]);
    expect(l.eta).toBe("3 days late");
    expect(l.status).toBe("No news for 10 days");
  });

  test("not shipped and undated: a glyph, Not shipped", () => {
    const l = line(parcel({ step: 1, carrier: null }));
    expect(l.lead).toEqual({ kind: "undated" });
    expect(l.eta).toBe("Not shipped");
    expect(l.sub).toBe("Amazon");
  });

  test("not shipped, the mail saying when it arrives: by when under it", () => {
    const l = line(
      parcel({ step: 1, carrier: null, eta: new Date(2026, 11, 8) }),
    );
    expect(l.eta).toBe("Not shipped");
    expect(l.etaSub).toBe(
      `by ${fmt.date(new Date(2026, 11, 8), { weekday: "short", now: NOW })}`,
    );
    expect(l.lead).toEqual({ kind: "date", at: new Date(2026, 11, 8) });
  });

  test("delivered: every cell on", () => {
    const l = line(parcel({ step: 4 }));
    expect(l.lead).toEqual({ kind: "delivered" });
    expect(l.cells).toEqual(["on", "on", "on", "on"]);
    expect(l.eta).toBe("Delivered");
  });
});

describe("timelineOf", () => {
  test("its mails, then the steps still to come as waiting", () => {
    const t = timelineOf(parcel({ step: 2, relay: true }), NOW, fmt);
    expect(
      t.map((e) => (e.kind === "event" ? `● ${e.what}` : `○ ${e.what}`)),
    ).toEqual(["● Shipped", "○ At pickup point", "○ Picked up"]);
    expect(t[0]!.kind === "event" && t[0]!.when).toBe("Today 07:40");
  });
});
