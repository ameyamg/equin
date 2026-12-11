import type { MailGivenFact } from "@plugins/apps/plugins/mail/plugins/sorting/core";
import type {
  MailFixture,
  MailFixtureMessage,
  MailFixtureParticipant,
  MailFixtureThread,
} from "@plugins/apps/plugins/mail/plugins/fixtures/core";

// Demo's mailbox, as a real person's inbox looks: three weeks of mail that
// fits the rest of the demo — the Lisbon trip being planned (the flight, the
// guesthouse in Alfama, Ana's tips, which Places keeps as "Friends' tips"),
// Tokyo next (Kenji, a rail-pass newsletter), piano (the teacher, a recital,
// sheet music) and everyday mail (a concert hall, the library, receipts, a
// friend's photo, one spam, one trash, a draft reply in progress). Nothing
// about equin. Every correspondent and business is fictional, on a
// `.example` domain; every id carries `demo`. HTML bodies carry only `cid:`
// images, never a remote one. An attachment's `dataPath` is below the
// workspace demo's `data/` folder.

const DEMO: MailFixtureParticipant = {
  name: "Demo",
  address: "demo@equin.example",
};

const ANA = { name: "Ana Ribeiro", address: "ana.ribeiro@correio.example" };
const KENJI = { name: "Kenji Mori", address: "kenji.mori@post.example" };
const LEA = { name: "Léa Martin", address: "lea.martin@maison.example" };
const TOM = { name: "Tom Martin", address: "tom.martin@maison.example" };
const MUM = { name: "Mum", address: "mum@famille.example" };
const AGNES = { name: "Agnès Roux", address: "agnes.roux@voisins.example" };
const HELENE = {
  name: "Hélène Garnier",
  address: "helene@garnier-piano.example",
};

/** The dentist's reminder carries the appointment as a calendar invite (the file viewer's Event tab). */
const DENTIST_INVITE = [
  "BEGIN:VCALENDAR",
  "VERSION:2.0",
  "PRODID:-//Cabinet dentaire Voltaire//Rendez-vous//FR",
  "METHOD:REQUEST",
  "BEGIN:VEVENT",
  "UID:rdv-demo-20261208-0915@dentaire-voltaire.example",
  "DTSTAMP:20261125T080000Z",
  "DTSTART;TZID=Europe/Paris:20261208T091500",
  "DTEND;TZID=Europe/Paris:20261208T100000",
  "SUMMARY:Dental check-up with Dr. Lefort",
  "LOCATION:Cabinet dentaire Voltaire\\, 12 boulevard Voltaire\\, 75011 Paris",
  "DESCRIPTION:Yearly check-up and cleaning.\\nPlease bring your carte Vitale.\\n",
  " To move or cancel\\, reply at least 48 hours ahead.",
  "ORGANIZER;CN=Cabinet dentaire Voltaire:mailto:rdv@dentaire-voltaire.example",
  "ATTENDEE;ROLE=REQ-PARTICIPANT;PARTSTAT=NEEDS-ACTION;CN=Demo:mailto:demo@equin.example",
  "STATUS:CONFIRMED",
  "END:VEVENT",
  "END:VCALENDAR",
  "",
].join("\r\n");

const LISBON = "Travel/Lisbon";
const TOKYO = "Travel/Tokyo";
const PIANO = "Piano";
const RECEIPTS = "Receipts";

const thread = (
  n: number,
  messages: MailFixtureMessage[],
): MailFixtureThread => ({
  // A Gmail-shaped thread id (the `thread` kind's grammar): 16 hex.
  id: `thread-0000000000000d${String(n).padStart(2, "0")}`,
  messages,
});
const msgId = (n: number, part: string) =>
  `mmsg-demo${String(n).padStart(2, "0")}${part}`;

/**
 * One mail on a parcel's way (a shop's order confirmation, its "preparing"
 * and "shipped" notices, a carrier's update), a thread of its own as shops
 * send them. It names the parcel's order or tracking number, so Deliveries
 * merges it into that parcel's timeline.
 */
const parcelMail = (
  n: number,
  mail: Pick<MailFixtureMessage, "ago" | "from" | "subject" | "text">,
  fact: Omit<Extract<MailGivenFact, { kind: "delivery" }>, "kind">,
  trackUrl?: string,
): MailFixtureThread =>
  thread(n, [
    {
      id: msgId(n, "a"),
      ...mail,
      to: [DEMO],
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: { kind: "delivery", ...fact },
        ...(trackUrl === undefined
          ? {}
          : { links: [{ action: "track", url: trackUrl }] }),
      },
    },
  ]);

// ── HTML helpers: simple, inline-styled, no remote images ──

const FONT =
  "font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif;color:#1f2933;line-height:1.5";

function card(opts: {
  brand: string;
  accent: string;
  body: string;
  footer: string;
}): string {
  return `<div style="background:#f4f5f7;padding:24px 0;${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="background:${opts.accent};color:#ffffff;padding:16px 24px;font-size:18px;font-weight:600;letter-spacing:0.02em">${opts.brand}</td></tr>
<tr><td style="padding:24px">${opts.body}</td></tr>
<tr><td style="padding:16px 24px;background:#fafafa;color:#6b7280;font-size:12px">${opts.footer}</td></tr>
</table>
</div>`;
}

function rows(items: readonly (readonly [string, string])[]): string {
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
${items
  .map(
    ([k, v]) =>
      `<tr><td style="padding:6px 0;color:#6b7280;border-bottom:1px solid #eef0f2">${k}</td><td style="padding:6px 0;text-align:right;border-bottom:1px solid #eef0f2">${v}</td></tr>`,
  )
  .join("\n")}
</table>`;
}

function receipt(opts: {
  brand: string;
  accent: string;
  intro: string;
  lines: readonly (readonly [string, string])[];
  total: string;
  footer: string;
}): string {
  return card({
    brand: opts.brand,
    accent: opts.accent,
    body: `<p style="margin:0 0 16px">${opts.intro}</p>
${rows(opts.lines)}
<p style="margin:16px 0 0;text-align:right;font-size:16px"><strong>Total ${opts.total}</strong></p>`,
    footer: opts.footer,
  });
}

// ── The flight, as the airline sends it ──

const FLIGHT_HTML = card({
  brand: "Atlantica Air",
  accent: "#0b4f6c",
  body: `<p style="margin:0 0 8px;font-size:20px;font-weight:600">You're going to Lisbon</p>
<p style="margin:0 0 20px;color:#4b5563">Booking reference <strong style="letter-spacing:0.08em">K7QZ4M</strong> · 1 passenger · Demo</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px;margin-bottom:16px">
<tr style="background:#eef6f9"><td style="padding:10px 12px"><strong>AT 1235</strong><br>Fri 11 Dec</td><td style="padding:10px 12px">Paris Orly (ORY)<br><strong>07:40</strong></td><td style="padding:10px 12px">Lisbon (LIS)<br><strong>09:20</strong> local</td></tr>
<tr><td style="padding:10px 12px"><strong>AT 1238</strong><br>Tue 15 Dec</td><td style="padding:10px 12px">Lisbon (LIS)<br><strong>18:55</strong></td><td style="padding:10px 12px">Paris Orly (ORY)<br><strong>22:30</strong> local</td></tr>
</table>
${rows([
  ["Seat, outbound", "14C"],
  ["Seat, return", "16A"],
  ["Cabin bag", "1 × 10 kg"],
  ["Fare paid", "€148.60"],
])}
<p style="margin:20px 0 0">Online check-in opens 30 hours before departure. Gate closes 30 minutes before take-off.</p>`,
  footer:
    "Atlantica Air · bookings@atlantica-air.example · Please don't reply to this message.",
});

// ── The guesthouse in Alfama ──

const GUESTHOUSE = {
  name: "Casa do Beco",
  address: "reservas@casadobeco.example",
};

const GUESTHOUSE_HTML = card({
  brand: "Casa do Beco · Alfama",
  accent: "#b45309",
  body: `<p style="margin:0 0 16px">Olá Demo,</p>
<p style="margin:0 0 16px">Thank you for choosing Casa do Beco. Your room is booked — we look forward to welcoming you to Alfama.</p>
${rows([
  ["Confirmation", "CB-2412-118"],
  ["Arrival", "Friday 11 December, from 13:00"],
  ["Departure", "Tuesday 15 December, by 11:00"],
  ["Room", "Small double with balcony (river view)"],
  ["Guests", "2"],
  ["Breakfast", "Included, 8:00–10:30"],
  ["4 nights", "€392.00, paid on arrival"],
])}
<p style="margin:16px 0 0">Arriving early? Leave your bags with us and go for a walk — the Miradouro de Santa Luzia is two minutes up the hill.</p>`,
  footer:
    "Casa do Beco · Beco das Flores 7, Alfama, Lisbon · reservas@casadobeco.example",
});

// ── The fado house's reservation, forwarded by the guesthouse as a message ──

/** The text file the fado house attached to its confirmation. */
const TASCA_DIRECTIONS = [
  "Tasca da Lua, how to find us",
  "",
  "Rua da Rosa 41, Bairro Alto, first floor. There is no sign:",
  "look for the green door between the bakery and the barber,",
  "and ring the bell marked LUA.",
  "",
  "Nearest stop: Elevador da Gloria (top), 4 minutes on foot.",
].join("\n");

/**
 * The fado house's confirmation as the guesthouse got it, forwarded on to
 * Demo attached whole (`message/rfc822`): its own HTML body and its own file.
 */
const TASCA_RESERVATION_EML = new TextEncoder().encode(
  [
    "From: Tasca da Lua <reservas@tascadalua.example>",
    "To: Casa do Beco <reservas@casadobeco.example>",
    "Subject: Reservation confirmed: Saturday 12 December, 2 seats",
    "Date: Mon, 30 Nov 2026 18:42:00 +0000",
    "Message-ID: <reservation-1212-6@tascadalua.example>",
    "MIME-Version: 1.0",
    'Content-Type: multipart/mixed; boundary="tasca-mixed"',
    "",
    "--tasca-mixed",
    'Content-Type: multipart/alternative; boundary="tasca-alt"',
    "",
    "--tasca-alt",
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Your reservation is confirmed: Saturday 12 December, doors 21:00, singing from 21:30. Table 6, 2 seats, under the name Demo.",
    "--tasca-alt",
    "Content-Type: text/html; charset=utf-8",
    "",
    card({
      brand: "Tasca da Lua · Bairro Alto",
      accent: "#7c3aed",
      body: `<p style="margin:0 0 16px">Boa noite Mariana,</p>
<p style="margin:0 0 16px">Your guests' seats are kept. We sing from 21:30; please arrive by 21:15, the door closes when the first fado begins.</p>
${rows([
  ["Date", "Saturday 12 December"],
  ["Doors", "21:00"],
  ["Table", "6"],
  ["Seats", "2, under the name Demo"],
  ["Minimum", "€15 per person (food and wine)"],
])}
<p style="margin:16px 0 0">How to find us is attached.</p>`,
      footer:
        "Tasca da Lua · Rua da Rosa 41, Bairro Alto · reservas@tascadalua.example",
    }),
    "--tasca-alt--",
    "--tasca-mixed",
    'Content-Type: text/plain; charset=utf-8; name="How to find us.txt"',
    'Content-Disposition: attachment; filename="How to find us.txt"',
    "Content-Transfer-Encoding: base64",
    "",
    btoa(TASCA_DIRECTIONS),
    "--tasca-mixed--",
    "",
  ].join("\r\n"),
);

// ── The concert hall's newsletter, its picture inline (cid:) ──

const HALL = {
  name: "Salle Garance",
  address: "newsletter@salle-garance.example",
};
/** The hall's newsletter list: an unsubscribe by mail (a demo sends it to nobody). */
const hallList = {
  listId: "Salle Garance members <members.salle-garance.example>",
  unsubscribe:
    "<mailto:unsubscribe@salle-garance.example?subject=unsubscribe>, <https://salle-garance.example/newsletter>",
  precedence: "bulk",
};
const HALL_IMAGE_CID = "alfama-dusk@salle-garance.example";

const HALL_HTML = `<div style="background:#1b1b2f;padding:24px 0;${FONT}">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;margin:0 auto;background:#ffffff;border-radius:8px;overflow:hidden">
<tr><td style="padding:16px 24px;font-size:13px;letter-spacing:0.2em;text-transform:uppercase;color:#7c3aed">Salle Garance · December</td></tr>
<tr><td><img src="cid:${HALL_IMAGE_CID}" alt="Lisbon rooftops at dusk" width="560" style="display:block;width:100%;height:auto"></td></tr>
<tr><td style="padding:24px">
<p style="margin:0 0 8px;font-size:22px;font-weight:600">Saudade: an evening of fado</p>
<p style="margin:0 0 16px;color:#4b5563">Thursday 17 December · 20:00 · Grande salle</p>
<p style="margin:0 0 20px">A voice, a Portuguese guitar and a viola: the songs of Lisbon's old quarters, sung the way they are after midnight in Alfama.</p>
<p style="margin:0 0 24px"><span style="display:inline-block;background:#7c3aed;color:#ffffff;padding:10px 18px;border-radius:6px;font-weight:600">Seats from €18</span></p>
<p style="margin:0 0 8px;font-weight:600">Also this month</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
<tr><td style="padding:6px 0;border-top:1px solid #eef0f2;color:#6b7280;width:110px">Sat 5 Dec</td><td style="padding:6px 0;border-top:1px solid #eef0f2">Schubert Impromptus — solo piano recital</td></tr>
<tr><td style="padding:6px 0;border-top:1px solid #eef0f2;color:#6b7280">Sun 13 Dec</td><td style="padding:6px 0;border-top:1px solid #eef0f2">Family concert: The Nutcracker, in 45 minutes</td></tr>
<tr><td style="padding:6px 0;border-top:1px solid #eef0f2;color:#6b7280">Thu 31 Dec</td><td style="padding:6px 0;border-top:1px solid #eef0f2">New Year's Eve waltzes</td></tr>
</table>
</td></tr>
<tr><td style="padding:16px 24px;background:#fafafa;color:#6b7280;font-size:12px">You receive this because you're a Salle Garance member. Box office open Tue–Sat, 12:00–19:00.</td></tr>
</table>
</div>`;

const HALL_NOVEMBER_HTML = card({
  brand: "Salle Garance · Late November",
  accent: "#7c3aed",
  body: `<p style="margin:0 0 12px;font-size:18px;font-weight:600">Last seats this week</p>
${rows([
  ["Tue 24 Nov", "Chamber evening: Brahms piano quartets"],
  ["Thu 26 Nov", "Young pianists' showcase (free)"],
  ["Sat 28 Nov", "Film with live orchestra"],
])}
<p style="margin:16px 0 0">Members get two seats for the price of one at the showcase.</p>`,
  footer: "Salle Garance · newsletter@salle-garance.example",
});

// ── The rail-pass newsletter ──

const RAIL = {
  name: "Nihon Rail Rover",
  address: "news@rail-rover.example",
};

const RAIL_HTML = card({
  brand: "Nihon Rail Rover",
  accent: "#be123c",
  body: `<p style="margin:0 0 8px;font-size:20px;font-weight:600">Spring in Japan, by train</p>
<p style="margin:0 0 16px">Cherry blossoms reach Tokyo in late March and follow the line north through April. One pass covers the trains between them.</p>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse;font-size:14px">
<tr style="background:#fff1f2"><td style="padding:8px 12px"><strong>Pass</strong></td><td style="padding:8px 12px;text-align:right"><strong>Adult</strong></td></tr>
<tr><td style="padding:8px 12px;border-bottom:1px solid #eef0f2">7 days</td><td style="padding:8px 12px;text-align:right;border-bottom:1px solid #eef0f2">¥50,000</td></tr>
<tr><td style="padding:8px 12px;border-bottom:1px solid #eef0f2">14 days</td><td style="padding:8px 12px;text-align:right;border-bottom:1px solid #eef0f2">¥80,000</td></tr>
<tr><td style="padding:8px 12px">Tokyo area, 3 days</td><td style="padding:8px 12px;text-align:right">¥15,000</td></tr>
</table>
<p style="margin:16px 0 0"><strong>Tip:</strong> seat reservations open one month before travel — book the morning trains out of Tokyo early.</p>`,
  footer:
    "Nihon Rail Rover is an independent pass reseller · news@rail-rover.example · Unsubscribe anytime.",
});

// ── The recital invite ──

const SCHOOL = {
  name: "École de musique du Canal",
  address: "concerts@ecole-du-canal.example",
};

const RECITAL_HTML = card({
  brand: "École de musique du Canal",
  accent: "#4338ca",
  body: `<p style="margin:0 0 16px">Dear Demo,</p>
<p style="margin:0 0 16px">You're warmly invited to play in our <strong>Winter Recital</strong> — adult students, every level, one short piece each, then mulled wine.</p>
${rows([
  ["When", "Sunday 20 December, 16:00"],
  ["Where", "The small hall, 14 quai de Jemmapes"],
  ["Rehearsal", "Saturday 19 December, 14:00–16:00"],
  ["Your piece", "Mendelssohn, Song without Words Op. 85 No. 1"],
])}
<p style="margin:16px 0 0">Please confirm by 10 December. Friends and family are welcome — bring as many as you like.</p>`,
  footer: "École de musique du Canal · concerts@ecole-du-canal.example",
});

// ── The photo book ──

const PHOTO_BOOK_HTML = card({
  brand: "Atelier Lumière",
  accent: "#0f766e",
  body: `<p style="margin:0 0 12px;font-size:18px;font-weight:600">Your photo book is on its way</p>
${rows([
  ["Title", "Rome & New York"],
  ["Format", "Large landscape, 48 pages, matte"],
  ["Order", "AL-1186"],
  ["Carrier", "Colis Rapide, tracking CR 3920 5518"],
  ["Expected", "Wednesday 25 November"],
])}
<p style="margin:16px 0 0">We hope you love it.</p>`,
  footer: "Atelier Lumière · orders@atelier-lumiere.example",
});

// ── The code forge's notifications ──

const FORGE = { name: "Gitforge", address: "notifications@gitforge.example" };
const forgeList = {
  listId: "demo/practice-timer <practice-timer.demo.gitforge.example>",
  unsubscribe: "<mailto:unsubscribe@gitforge.example?subject=practice-timer>",
  precedence: "list",
};

// ── The shops and carriers parcels come from ──

const ATELIER_LUMIERE = {
  name: "Atelier Lumière",
  address: "orders@atelier-lumiere.example",
};
const COLIS_RAPIDE = {
  name: "Colis Rapide",
  address: "suivi@colis-rapide.example",
};
const POSTE_EXPRESS = {
  name: "Poste Express",
  address: "suivi@poste-express.example",
};
const FOULEE = { name: "Foulée", address: "commandes@foulee.example" };
const MAISON_LIN = {
  name: "Maison Lin",
  address: "atelier@maison-lin.example",
};
const BROCANTE = {
  name: "Brocante en ligne",
  address: "commandes@brocante-en-ligne.example",
};
const LUMEN_STUDIO = {
  name: "Lumen Studio",
  address: "hello@lumen-studio.example",
};
const MAISON_DU_THE = {
  name: "Maison du Thé",
  address: "commandes@maison-du-the.example",
};
const BON_VOYAGEUR = {
  name: "Le Bon Voyageur",
  address: "shop@bon-voyageur.example",
};
const ATELIER_YOGA = {
  name: "Atelier Yoga",
  address: "boutique@atelier-yoga.example",
};

// ── The mailbox ──

const THREADS: MailFixtureThread[] = [
  // Today
  thread(1, [
    {
      id: msgId(1, "a"),
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "offer",
          title: "Saudade: an evening of fado",
          startsAt: { days: 15, time: "20:00" },
          place: "Salle Garance, Grande salle",
          price: "Seats from €18",
        },
        links: [
          { action: "book", url: "https://salle-garance.example/saudade" },
        ],
      },
      list: hallList,
      ago: { minutes: 35 },
      from: HALL,
      to: [DEMO],
      subject: "December at Salle Garance: Saudade, an evening of fado",
      html: HALL_HTML,
      text: "Saudade: an evening of fado — Thursday 17 December, 20:00, Grande salle. Seats from €18.\n\nAlso this month: Schubert Impromptus (Sat 5 Dec), The Nutcracker family concert (Sun 13 Dec), New Year's Eve waltzes (Thu 31 Dec).",
      attachments: [
        {
          filename: "alfama-at-dusk.png",
          mimeType: "image/png",
          source: { dataPath: "home/Alfama at dusk.png" },
          contentId: HALL_IMAGE_CID,
        },
      ],
      unread: true,
    },
  ]),
  thread(2, [
    {
      id: msgId(2, "a"),
      sort: { bundle: "direct", needsYou: true },
      ago: { hours: 1, minutes: 45 },
      from: KENJI,
      to: [DEMO],
      subject: "Tokyo in April — which week?",
      text: "Hi Demo!\n\nMy sister just asked if she can have the spare room in April, so I need to choose: are you coming the first week or the second? The first week is peak sakura but everything is packed. The second is calmer and the trees in Yanaka are usually still pink.\n\nAlso — do you want to come to my choir's concert? It's on the 11th.\n\nKenji",
      mailboxes: ["inbox", TOKYO],
      unread: true,
    },
  ]),
  thread(3, [
    {
      id: msgId(3, "a"),
      sort: {
        bundle: "updates",
        needsYou: true,
        fact: {
          kind: "deadline",
          title: "Collect Lisbon on Foot at the library",
          dueAt: { days: 3, time: "18:00" },
        },
      },
      ago: { hours: 4, minutes: 10 },
      from: {
        name: "Bibliothèque du Faubourg",
        address: "reservations@bibliotheque-faubourg.example",
      },
      to: [DEMO],
      subject: "Your reservation is ready to collect",
      text: "Hello,\n\nThe item you reserved is waiting for you at the loans desk:\n\n  Lisbon on Foot — 12 walks through the old city\n\nWe'll keep it for you until Saturday 5 December.\n\nOpening hours: Tue–Fri 10:00–19:00, Sat 10:00–18:00.\n\nBibliothèque du Faubourg",
      unread: true,
    },
  ]),
  thread(4, [
    {
      id: msgId(4, "a"),
      sort: { bundle: "direct", needsYou: false },
      ago: { hours: 7, minutes: 20 },
      from: LEA,
      to: [DEMO],
      subject: "Found this from our trip!",
      text: "Look what I found while clearing my phone — tram 28, the morning we got the front seats. You're going to love it all over again.\n\nSend me one from the balcony when you're there!\n\nLéa",
      attachments: [
        {
          filename: "tram 28.png",
          mimeType: "image/png",
          source: { dataPath: "home/Pictures/Trips/Lisbon/tram 28.png" },
        },
      ],
      mailboxes: ["inbox", LISBON],
      unread: true,
    },
  ]),

  // Yesterday
  thread(5, [
    {
      id: msgId(5, "a"),
      sort: { bundle: "direct", needsYou: true },
      ago: { hours: 20 },
      from: AGNES,
      to: [DEMO],
      subject: "Plants while you're in Lisbon?",
      text: "Hello neighbour!\n\nTom mentioned you're away the week of the 11th. I'm happy to water your plants again — just leave the key in my letterbox like last time. How often does the big fig need it?\n\nAgnès (3rd floor)",
    },
    {
      id: msgId(5, "b"),
      ago: { hours: 18, minutes: 30 },
      from: DEMO,
      to: [AGNES],
      subject: "Re: Plants while you're in Lisbon?",
      text: "Agnès, you're a star — thank you!\n\nThe fig wants a big glass of water twice a week, the others once. I'll leave the key on Thursday evening, and",
      mailboxes: ["drafts"],
      draft: true,
    },
  ]),
  thread(6, [
    {
      id: msgId(6, "a"),
      ago: { days: 1, hours: 2 },
      from: {
        name: "Prize Department",
        address: "winner@lucky-draw.example",
      },
      to: [DEMO],
      subject: "CONGRATULATIONS!!! You have been selected (ref 99-2041)",
      text: "Dear valued customer,\n\nYour email address was selected in our annual draw. To claim your prize of €850,000 please reply with your full name, bank details and a processing fee of €49.\n\nAct now, this offer expires in 24 hours!",
      mailboxes: ["spam"],
      unread: true,
    },
  ]),
  thread(7, [
    {
      id: msgId(7, "a"),
      sort: { bundle: "direct", needsYou: true },
      ago: { days: 1, hours: 9 },
      from: HELENE,
      to: [DEMO],
      subject: "Can we move Thursday's lesson?",
      text: "Hello Demo,\n\nI've been asked to accompany a student's exam next Thursday afternoon, so I can't do our 18:00. Could we move to Saturday 5th instead? I have 10:30 or 15:00.\n\nBest,\nHélène",
      mailboxes: ["inbox", PIANO],
    },
    {
      id: msgId(7, "b"),
      ago: { days: 1, hours: 6 },
      from: DEMO,
      to: [HELENE],
      subject: "Re: Can we move Thursday's lesson?",
      text: "Hello Hélène,\n\nNo problem at all — Saturday 10:30 is perfect. It gives me two more days with the Mendelssohn, which I need!\n\nSee you then,\nDemo",
      mailboxes: ["sent", PIANO],
    },
    {
      id: msgId(7, "c"),
      sort: {
        bundle: "direct",
        needsYou: false,
        fact: {
          kind: "event",
          title: "Piano lesson with Hélène",
          startsAt: { days: 4, time: "10:30" },
          endsAt: { days: 4, time: "11:30" },
          allDay: false,
        },
      },
      ago: { days: 1, hours: 5 },
      from: HELENE,
      to: [DEMO],
      subject: "Re: Can we move Thursday's lesson?",
      text: "Perfect, Saturday 10:30 then. Bring the Mendelssohn and we'll work on the left hand under the melody — slowly!\n\nHélène",
      mailboxes: ["inbox", PIANO],
    },
  ]),
  thread(8, [
    {
      id: msgId(8, "a"),
      sort: {
        bundle: "social",
        needsYou: false,
        fact: {
          kind: "event",
          title: "Canal loop run, 8 km",
          startsAt: { days: 6, time: "08:30" },
          allDay: false,
          place: "Jaurès steps, Canal Saint-Martin",
        },
      },
      list: {
        listId: "Canal Runners <runs.canal-runners.example>",
        unsubscribe: "<mailto:leave@canal-runners.example?subject=leave>",
        precedence: "list",
      },
      ago: { days: 1, hours: 20 },
      from: { name: "Canal Runners", address: "hello@canal-runners.example" },
      // Sent through a mailing service for the club: Mail says "via" it.
      sender: { address: "bounces@clubmailer.example" },
      signedBy: ["clubmailer.example"],
      to: [DEMO],
      subject: "Sunday run: canal loop, 8:30 at Jaurès",
      text: "Morning all,\n\nThis Sunday we're doing the canal loop: up to La Villette and back, 8 km, easy pace. Meet at 8:30 by the Jaurès steps. Croissants after at the usual place.\n\nIf it rains we run anyway.\n\n— Marc, for Canal Runners",
    },
  ]),
  // The airline moves the Lisbon trip's return flight (thread 19's second
  // leg): the trip's item shows the old time struck out and who said so.
  thread(78, [
    {
      id: msgId(78, "a"),
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "booking",
          type: "flight",
          title: "Flight AT 1238, Lisbon → Paris",
          startsAt: { days: 14, time: "19:40" },
          previousStartsAt: { days: 14, time: "18:55" },
          allDay: false,
          place: "Lisbon (LIS)",
          number: "AT 1238",
          reference: "K7QZ4M",
          from: "Lisbon",
          to: "Paris",
        },
        links: [
          {
            action: "manage",
            url: "https://atlantica-air.example/manage/K7QZ4M",
          },
        ],
      },
      ago: { days: 1 },
      from: {
        name: "Atlantica Air",
        address: "bookings@atlantica-air.example",
      },
      to: [DEMO],
      subject: "Schedule change K7QZ4M: your flight on 15 December",
      text: "Booking reference K7QZ4M\n\nWe've had to change the time of your return flight. Your seat and your bag stay as booked.\n\nAT 1238 · Tue 15 Dec · Lisbon → Paris Orly\nNow leaves at 19:40 (was 18:55), lands at 23:15 local.\n\nNothing to do if the new time suits you. If it doesn't, you can change to another flight for free in Manage booking.\n\nAtlantica Air",
      unread: true,
    },
  ]),

  // This week
  thread(9, [
    {
      id: msgId(9, "a"),
      sort: { bundle: "promotional", needsYou: false },
      list: {
        listId: "Nihon Rail Rover news <news.rail-rover.example>",
        unsubscribe:
          "<mailto:unsubscribe@rail-rover.example?subject=unsubscribe>, <https://rail-rover.example/unsubscribe>",
        precedence: "bulk",
      },
      ago: { days: 2, hours: 3 },
      from: RAIL,
      to: [DEMO],
      subject: "Spring in Japan, by train — passes and blossom dates",
      html: RAIL_HTML,
      mailboxes: ["inbox", TOKYO],
      unread: true,
    },
  ]),
  thread(10, [
    {
      id: msgId(10, "a"),
      sort: { bundle: "direct", needsYou: true },
      ago: { days: 2, hours: 6 },
      from: MUM,
      to: [DEMO],
      subject: "Christmas",
      text: "Darling,\n\nAre you coming down on the 23rd or the 24th? Your brother is driving from Lyon on the 23rd and could pick you up at the station.\n\nAnd will you play something for us this year? Grandpa still talks about last Christmas.\n\nLots of love,\nMum",
    },
    {
      id: msgId(10, "b"),
      ago: { days: 2, hours: 1 },
      from: DEMO,
      to: [MUM],
      subject: "Re: Christmas",
      text: "Hi Mum,\n\nThe 23rd — I'll take the 15:12 train, so tell him around 17:30.\n\nAnd yes, I'll play. I'm learning a Mendelssohn piece for a recital on the 20th, so you'll get the rehearsed version.\n\nLove,\nDemo",
      mailboxes: ["sent"],
    },
  ]),
  thread(11, [
    {
      id: msgId(11, "a"),
      sort: {
        bundle: "going-out",
        needsYou: true,
        fact: {
          kind: "event",
          title: "Winter Recital",
          startsAt: { days: 21, time: "16:00" },
          allDay: false,
          place: "14 quai de Jemmapes, Paris 10",
        },
      },
      ago: { days: 3, hours: 1 },
      from: SCHOOL,
      to: [DEMO],
      subject: "Invitation: Winter Recital, Sunday 20 December",
      html: RECITAL_HTML,
      mailboxes: ["inbox", PIANO],
      starred: true,
    },
  ]),
  thread(12, [
    {
      id: msgId(12, "a"),
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "receipt",
          amount: { amount: 10.9, currency: "EUR" },
          text: "Bike share, November",
        },
      },
      ago: { days: 3, hours: 4 },
      from: { name: "Vélo Vert", address: "receipts@velo-vert.example" },
      to: [DEMO],
      subject: "Your November receipt",
      html: receipt({
        brand: "Vélo Vert",
        accent: "#15803d",
        intro: "Thanks for riding with us in November.",
        lines: [
          ["Monthly pass", "€8.90"],
          ["Extra time, 3 rides", "€2.00"],
          ["Rides this month", "23 · 61 km"],
        ],
        total: "€10.90",
        footer: "Vélo Vert bike share · receipts@velo-vert.example",
      }),
      mailboxes: ["inbox", RECEIPTS],
    },
  ]),
  thread(13, [
    {
      id: msgId(13, "a"),
      sort: { bundle: "direct", needsYou: true },
      ago: { days: 4, hours: 2 },
      from: LEA,
      to: [DEMO],
      cc: [TOM],
      subject: "Dinner at ours Saturday?",
      text: "Hey! Tom is making his famous lasagne on Saturday — come around 20:00? Bring nothing. Well, maybe bring dessert.\n\nL.",
    },
    {
      id: msgId(13, "b"),
      ago: { days: 4 },
      from: DEMO,
      to: [LEA],
      cc: [TOM],
      subject: "Re: Dinner at ours Saturday?",
      text: "Yes please! I'll bring a tarte tatin. Is the digicode still the same?\n\nDemo",
      mailboxes: ["sent"],
    },
    {
      id: msgId(13, "c"),
      sort: { bundle: "direct", needsYou: false },
      ago: { days: 3, hours: 20 },
      from: TOM,
      to: [DEMO],
      cc: [LEA],
      subject: "Re: Dinner at ours Saturday?",
      text: "Still 4B12, third floor left. Tarte tatin accepted with enthusiasm.\n\nTom",
    },
  ]),
  thread(14, [
    {
      id: msgId(14, "a"),
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "booking",
          type: "stay",
          title: "Casa do Beco",
          startsAt: { days: 17, time: "13:00" },
          endsAt: { days: 21, time: "11:00" },
          allDay: false,
          place: "Beco das Flores 7, Alfama, Lisbon",
          city: "Lisbon",
          reference: "CB-2412-118",
          balanceDue: {
            amount: { amount: 392, currency: "EUR" },
            dueAt: { days: 17 },
          },
        },
        links: [
          {
            action: "manage",
            url: "https://casadobeco.example/booking/CB-2412-118",
          },
        ],
      },
      ago: { days: 8 },
      from: GUESTHOUSE,
      to: [DEMO],
      subject: "Booking confirmed: Casa do Beco, 11–15 December",
      html: GUESTHOUSE_HTML,
      mailboxes: ["inbox", LISBON],
    },
    {
      id: msgId(14, "b"),
      ago: { days: 7, hours: 2 },
      from: DEMO,
      to: [GUESTHOUSE],
      subject: "Re: Booking confirmed: Casa do Beco, 11–15 December",
      text: "Olá, and thank you!\n\nOne question: could you recommend a small fado evening near you on the Saturday, and reserve two seats if it's possible? A friend told me about a place with no sign, but I can't find it on any map.\n\nObrigado,\nDemo",
      mailboxes: ["sent", LISBON],
    },
    {
      id: msgId(14, "c"),
      sort: {
        bundle: "direct",
        needsYou: false,
        fact: {
          kind: "booking",
          type: "table",
          title: "Fado at Tasca da Lua, 2 seats",
          startsAt: { days: 14, time: "21:30" },
          allDay: false,
          place: "Rua da Rosa 41, Bairro Alto, Lisbon",
          city: "Lisbon",
          note: "Table 6, doors at 21:00",
        },
      },
      ago: { days: 4, hours: 5 },
      from: GUESTHOUSE,
      to: [DEMO],
      subject: "Re: Booking confirmed: Casa do Beco, 11–15 December",
      text: "Olá Demo,\n\nYour friend has good taste — that must be Tasca da Lua, upstairs in Bairro Alto, and it has never had a sign. We reserved two seats for Saturday at 21:30 (doors at 21:00, table 6). The ticket is attached: show it on your phone at the door. I forwarded you their confirmation too, it says how to find the door.\n\nAté breve,\nMariana, Casa do Beco",
      attachments: [
        {
          filename: "Fado night ticket.pdf",
          mimeType: "application/pdf",
          source: { dataPath: "home/Fado night ticket.pdf" },
        },
        {
          filename: "Reservation confirmed - Tasca da Lua.eml",
          mimeType: "message/rfc822",
          source: { bytes: TASCA_RESERVATION_EML },
        },
      ],
      mailboxes: ["inbox", LISBON],
      starred: true,
    },
  ]),
  thread(15, [
    {
      id: msgId(15, "a"),
      sort: {
        bundle: "updates",
        needsYou: false,
        fact: {
          kind: "event",
          title: "Dental check-up with Dr. Lefort",
          startsAt: { days: 11, time: "09:15" },
          endsAt: { days: 11, time: "10:00" },
          allDay: false,
          place: "12 boulevard Voltaire, Paris 11",
        },
      },
      ago: { days: 5, hours: 3 },
      from: {
        name: "Cabinet dentaire Voltaire",
        address: "rdv@dentaire-voltaire.example",
      },
      to: [DEMO],
      subject: "Reminder: appointment on Tuesday 8 December, 9:15",
      text: "Hello,\n\nThis is a reminder of your check-up with Dr. Lefort on Tuesday 8 December at 9:15.\n\nTo move or cancel, reply to this message at least 48 hours ahead.\n\nCabinet dentaire Voltaire",
      attachments: [
        {
          filename: "invite.ics",
          mimeType: "text/calendar",
          source: { bytes: new TextEncoder().encode(DENTIST_INVITE) },
        },
      ],
    },
  ]),

  // Last week
  thread(16, [
    {
      id: msgId(16, "a"),
      ago: { days: 6, hours: 4 },
      from: DEMO,
      to: [ANA],
      subject: "We're coming 11–15 Dec! Your tips?",
      text: "Ana!\n\nIt's booked: we land on Friday the 11th and fly back Tuesday evening. We're staying in Alfama this time.\n\nYou know Lisbon better than anyone — where should we eat, drink and listen to fado? And when can we see you?\n\nDemo",
      mailboxes: ["sent", LISBON],
    },
    {
      id: msgId(16, "b"),
      sort: {
        bundle: "direct",
        needsYou: false,
        // 11–15 December: the trip's days after this message's own.
        journey: {
          place: "Lisbon",
          startsOn: { days: 15 },
          endsOn: { days: 19 },
        },
      },
      ago: { days: 5, hours: 20 },
      from: ANA,
      to: [DEMO],
      subject: "Re: We're coming 11–15 Dec! Your tips?",
      text: "YES. Finally!\n\nMy list, in order of importance:\n\n1. Fado: the small place in Bairro Alto with no sign. Go after 10 pm, when the neighbours start singing.\n2. Drinks: the bar on top of the car park on Calçada do Combro — take the lift to the top floor and keep going.\n3. Dinner: Taberna do Largo, near the cathedral. No reservations, go at 19:00 or wait an hour. Order whatever fish the owner points at.\n4. Pastries: the bakery at the bottom of my street opens at 7. The custard tarts come out warm at 8.\n5. Tram 28: board at Martim Moniz, the first stop, or you'll stand the whole way.\n6. Sunset: the steps by the river at Ribeira das Naus, with a beer from the kiosk.\n\nI'm free Saturday lunch and Monday evening. Sunday I'm at my parents' in Sintra — come along if you go!\n\nBeijinhos,\nAna",
      mailboxes: ["inbox", LISBON],
      starred: true,
    },
    {
      id: msgId(16, "c"),
      ago: { days: 5, hours: 10 },
      from: DEMO,
      to: [ANA],
      subject: "Re: We're coming 11–15 Dec! Your tips?",
      text: "This is perfect — every single one is saved on my map now, under \"Friends' tips\".\n\nSaturday lunch it is, and yes to Sintra on Sunday if your parents don't mind. We'll bring something from Paris.\n\nDemo",
      mailboxes: ["sent", LISBON],
    },
  ]),
  thread(17, [
    {
      id: msgId(17, "a"),
      sort: { bundle: "money", needsYou: false },
      ago: { days: 6, hours: 9 },
      from: {
        name: "Banque du Faubourg",
        address: "no-reply@banque-faubourg.example",
      },
      to: [DEMO],
      subject: "Your November statement is available",
      text: "Hello,\n\nYour statement for current account ending 4417 is available in your online space.\n\nFor your security, we will never ask for your password by email.\n\nBanque du Faubourg",
      mailboxes: [],
    },
  ]),
  thread(18, [
    {
      id: msgId(18, "a"),
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Photo book: Rome & New York",
          shop: "Atelier Lumière",
          carrier: "Colis Rapide",
          order: "AL-1186",
          tracking: "CR39205518",
          step: 2,
        },
      },
      ago: { days: 7, hours: 6 },
      from: {
        name: "Atelier Lumière",
        address: "orders@atelier-lumiere.example",
      },
      to: [DEMO],
      subject: 'Shipped: your photo book "Rome & New York"',
      html: PHOTO_BOOK_HTML,
      mailboxes: ["Travel"],
    },
  ]),
  thread(19, [
    {
      id: msgId(19, "a"),
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "booking",
          type: "flight",
          title: "Flight AT 1235, Paris → Lisbon",
          startsAt: { days: 18, time: "07:40" },
          allDay: false,
          place: "Paris Orly (ORY)",
          number: "AT 1235",
          reference: "K7QZ4M",
          from: "Paris",
          to: "Lisbon",
          parts: [
            {
              type: "flight",
              title: "Flight AT 1238, Lisbon → Paris",
              startsAt: { days: 22, time: "18:55" },
              place: "Lisbon (LIS)",
              from: "Lisbon",
              to: "Paris",
              number: "AT 1238",
            },
          ],
        },
        links: [
          {
            action: "manage",
            url: "https://atlantica-air.example/manage/K7QZ4M",
          },
        ],
      },
      ago: { days: 9 },
      from: {
        name: "Atlantica Air",
        address: "bookings@atlantica-air.example",
      },
      to: [DEMO],
      subject: "Your booking K7QZ4M: Paris – Lisbon, 11 December",
      html: FLIGHT_HTML,
      text: "Booking reference K7QZ4M\n\nAT 1235 · Fri 11 Dec · Paris Orly 07:40 → Lisbon 09:20\nAT 1238 · Tue 15 Dec · Lisbon 18:55 → Paris Orly 22:30\n\nSeats 14C / 16A · 1 cabin bag · €148.60",
      mailboxes: ["inbox", LISBON],
    },
  ]),
  thread(20, [
    {
      id: msgId(20, "a"),
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "receipt",
          amount: { amount: 19.5, currency: "EUR" },
          text: "Cinema, 2 seats",
        },
      },
      ago: { days: 9, hours: 5 },
      from: {
        name: "Cinéma du Canal",
        address: "billets@cinema-du-canal.example",
      },
      to: [DEMO],
      subject: "Your tickets: Thursday 19 November, 20:45",
      html: receipt({
        brand: "Cinéma du Canal",
        accent: "#991b1b",
        intro: "Show this email at the door. Screen 2, seats F7–F8.",
        lines: [
          ["Full price × 1", "€11.50"],
          ["Member price × 1", "€8.00"],
        ],
        total: "€19.50",
        footer: "Cinéma du Canal · billets@cinema-du-canal.example",
      }),
      mailboxes: [RECEIPTS],
    },
  ]),
  thread(21, [
    {
      id: msgId(21, "a"),
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "receipt",
          amount: { amount: 32.6, currency: "EUR" },
          text: "Sheet music order PC-58213",
        },
      },
      ago: { days: 10, hours: 2 },
      from: {
        name: "Partition & Co",
        address: "commandes@partition-co.example",
      },
      to: [DEMO],
      subject: "Order PC-58213 confirmed",
      html: receipt({
        brand: "Partition & Co · sheet music",
        accent: "#6d28d9",
        intro: "Thank you for your order — it ships tomorrow.",
        lines: [
          ["Mendelssohn, Songs without Words (urtext)", "€24.50"],
          ["Pencil and eraser set", "€3.20"],
          ["Shipping", "€4.90"],
        ],
        total: "€32.60",
        footer: "Partition & Co · commandes@partition-co.example",
      }),
      mailboxes: ["inbox", RECEIPTS, PIANO],
    },
  ]),
  thread(22, [
    {
      id: msgId(22, "a"),
      sort: { bundle: "other", needsYou: false },
      ago: { days: 11, hours: 4 },
      from: {
        name: "Syndic Saint-Maur",
        address: "gestion@syndic-saint-maur.example",
      },
      to: [DEMO],
      subject: "Water cut on Tuesday morning",
      text: "Dear residents,\n\nThe water will be cut on Tuesday from 8:00 to 12:00 while the riser in staircase B is replaced. We apologise for the inconvenience.\n\nThe building management",
      mailboxes: [],
    },
  ]),
  thread(23, [
    {
      id: msgId(23, "a"),
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "receipt",
          amount: { amount: 19.29, currency: "EUR" },
          text: "Groceries, delivered",
        },
      },
      ago: { days: 12, hours: 3 },
      from: {
        name: "Marché Oberkampf",
        address: "commandes@marche-oberkampf.example",
      },
      to: [DEMO],
      subject: "Delivered: your groceries",
      html: receipt({
        brand: "Marché Oberkampf",
        accent: "#ca8a04",
        intro: "Delivered Sunday at 10:42. Enjoy!",
        lines: [
          ["Eggs, free range × 6", "€3.40"],
          ["Tomatoes, 1 kg", "€3.90"],
          ["Feta", "€4.20"],
          ["Sourdough loaf", "€4.80"],
          ["Delivery", "€2.99"],
        ],
        total: "€19.29",
        footer: "Marché Oberkampf · commandes@marche-oberkampf.example",
      }),
      mailboxes: [RECEIPTS],
    },
  ]),
  thread(24, [
    {
      id: msgId(24, "a"),
      ago: { days: 13, hours: 6 },
      from: DEMO,
      to: [KENJI],
      subject: "Spring?",
      text: "Kenji!\n\nLisbon is booked for December, and I keep thinking Tokyo should be next. Would April work for you? I'd love to see Yanaka again and finally hear your choir.\n\nDemo",
      mailboxes: ["sent", TOKYO],
    },
    {
      id: msgId(24, "b"),
      sort: { bundle: "direct", needsYou: false },
      ago: { days: 12, hours: 18 },
      from: KENJI,
      to: [DEMO],
      subject: "Re: Spring?",
      text: "April is perfect!! The spare room is yours. Get a rail pass if you want to go out to the mountains — I'll take you to the onsen town I told you about.\n\nKenji",
      mailboxes: [TOKYO],
    },
  ]),

  // Two and three weeks ago
  thread(25, [
    {
      id: msgId(25, "a"),
      sort: { bundle: "updates", needsYou: false },
      ago: { days: 14, hours: 2 },
      from: {
        name: "Bibliothèque du Faubourg",
        address: "prets@bibliotheque-faubourg.example",
      },
      to: [DEMO],
      subject: "Your loans are due in 3 days",
      text: "Hello,\n\nThe following loans are due back on Monday 16 November:\n\n  - Piano Technique for Grown-ups\n  - The Art of the Japanese Bath\n\nYou can renew them once online.\n\nBibliothèque du Faubourg",
      mailboxes: [],
    },
  ]),
  thread(26, [
    {
      id: msgId(26, "a"),
      ago: { days: 15, hours: 1 },
      from: {
        name: "Maison Plume",
        address: "offres@maison-plume.example",
      },
      to: [DEMO],
      subject: "Last chance: 40% off throw cushions",
      text: "Our cushion sale ends tonight at midnight. 40% off every throw cushion, while stocks last.",
      mailboxes: ["trash"],
    },
  ]),
  thread(27, [
    {
      id: msgId(27, "a"),
      sort: { bundle: "updates", needsYou: false },
      ago: { days: 16, hours: 3 },
      from: {
        name: "Accord Parfait",
        address: "rdv@accord-parfait.example",
      },
      to: [DEMO],
      subject: "Piano tuning confirmed: Monday 16 November, 14:00",
      text: "Hello,\n\nYour tuning is confirmed for Monday 16 November at 14:00, Rue Saint-Maur. Our tuner, Julien, will need about an hour and a quiet room.\n\nAccord Parfait",
      mailboxes: [PIANO],
    },
  ]),
  thread(28, [
    {
      id: msgId(28, "a"),
      sort: { bundle: "going-out", needsYou: false },
      list: hallList,
      ago: { days: 17, hours: 5 },
      from: HALL,
      to: [DEMO],
      subject: "Last seats this week at Salle Garance",
      html: HALL_NOVEMBER_HTML,
    },
  ]),
  thread(29, [
    {
      id: msgId(29, "a"),
      sort: {
        bundle: "direct",
        needsYou: false,
        journey: { place: "Lisbon" },
      },
      ago: { days: 19, hours: 8 },
      from: ANA,
      to: [DEMO],
      subject: "Are you finally coming in December?",
      text: "You promised! The city is lovely in December — no crowds, the lights are up and it's still 15°.\n\nTell me the dates and I'll keep them free.\n\nAna",
      mailboxes: [LISBON],
    },
    {
      id: msgId(29, "b"),
      ago: { days: 19, hours: 2 },
      from: DEMO,
      to: [ANA],
      subject: "Re: Are you finally coming in December?",
      text: "I am! Looking at the week of the 11th — I'll book the flights this week and tell you.\n\nDemo",
      mailboxes: ["sent", LISBON],
    },
  ]),
  thread(30, [
    {
      id: msgId(30, "a"),
      sort: { bundle: "promotional", needsYou: false },
      list: {
        listId: "Atlantica Air offers <offers.atlantica-air.example>",
        unsubscribe: "<mailto:offers-stop@atlantica-air.example>",
        precedence: "bulk",
      },
      ago: { days: 20, hours: 4 },
      from: {
        name: "Atlantica Air",
        address: "offers@atlantica-air.example",
      },
      to: [DEMO],
      subject: "Winter sun from €39: Lisbon, Porto, Madeira",
      text: "Escape the grey: one-way fares from Paris Orly to Lisbon from €39, Porto from €45 and Madeira from €69. Book by 15 November for travel until 28 February.",
      mailboxes: ["Travel"],
    },
  ]),
  // ── Mail v2's bundles: what Demo's everyday mail is made of, each sorted
  // (given with the mail: the demo has no model to ask) ──

  // Code: the practice-timer repository (Documents/Code in Files).
  thread(31, [
    {
      id: msgId(31, "a"),
      ago: { hours: 2, minutes: 5 },
      from: FORGE,
      to: [DEMO],
      subject: "Re: [demo/practice-timer] Count down in the tab title (#14)",
      text: "noor-h requested changes on this pull request.\n\n> I'd keep the old behaviour behind a setting: some people practise with the tab hidden and want silence.\n\nCan you add the setting, then I'll approve.\n\n—\nReply to this email directly or view it on Gitforge:\nhttps://gitforge.example/demo/practice-timer/pull/14",
      unread: true,
      sort: {
        bundle: "code",
        needsYou: true,
        fact: {
          kind: "pr",
          repo: "demo/practice-timer",
          number: 14,
          title: "Count down in the tab title",
          isIssue: false,
          state: "changes",
          waitingOnYou: true,
        },
        links: [
          {
            action: "open",
            url: "https://gitforge.example/demo/practice-timer/pull/14",
          },
        ],
      },
      list: forgeList,
    },
  ]),
  thread(32, [
    {
      id: msgId(32, "a"),
      ago: { hours: 9 },
      from: FORGE,
      to: [DEMO],
      subject:
        "Re: [demo/practice-timer] Metronome clicks drift after 10 minutes (#11)",
      text: "kai-lindqvist merged #13 into main: fix the drift by scheduling clicks on the audio clock.\n\nClosed #11 as completed.",
      sort: {
        bundle: "code",
        needsYou: false,
        fact: {
          kind: "pr",
          repo: "demo/practice-timer",
          number: 13,
          title: "Schedule clicks on the audio clock",
          isIssue: false,
          state: "merged",
          waitingOnYou: false,
        },
      },
      list: forgeList,
    },
  ]),
  thread(33, [
    {
      id: msgId(33, "a"),
      ago: { days: 1, hours: 4 },
      from: FORGE,
      to: [DEMO],
      subject: "[demo/practice-timer] Release v0.4.0",
      text: "v0.4.0 is out: the session log now exports to CSV, and the big start button works with a foot pedal.",
      sort: { bundle: "code", needsYou: false },
      list: forgeList,
    },
  ]),

  // Account & security: a code still in use, one expired, a sign-in alert.
  thread(34, [
    {
      id: msgId(34, "a"),
      ago: { minutes: 12 },
      from: {
        name: "Consigne Express",
        address: "pickup@consigne-express.example",
      },
      to: [DEMO],
      subject: "Your parcel is in locker 27 — pickup code inside",
      text: "Hello,\n\nYour parcel from Papeterie Rive is waiting in locker 27 at Consigne Express, 41 rue Oberkampf.\n\nPickup code: 731 064\n\nThe code works until Saturday, 20:00. After that the parcel goes back to the sender.",
      unread: true,
      sort: {
        bundle: "purchases",
        needsYou: true,
        fact: {
          kind: "code",
          code: "731 064",
          expiresAt: { days: 3, time: "20:00" },
        },
      },
    },
  ]),
  thread(35, [
    {
      id: msgId(35, "a"),
      ago: { hours: 3 },
      from: { name: "Cloud Nine", address: "security@cloudnine.example" },
      to: [DEMO],
      subject: "New sign-in to your Cloud Nine account",
      text: "We noticed a new sign-in to your account.\n\nDevice: Windows laptop, Chrome\nPlace: near Lyon, France\nTime: today, 07:12\n\nIf this was you, there is nothing to do. If not, change your password now.",
      unread: true,
      sort: {
        bundle: "account",
        needsYou: true,
        fact: {
          kind: "alert",
          title: "New sign-in to Cloud Nine",
          text: "Windows laptop · near Lyon, France · today 07:12",
        },
        links: [
          {
            action: "check",
            url: "https://cloudnine.example/security/activity",
          },
        ],
      },
    },
  ]),
  thread(36, [
    {
      id: msgId(36, "a"),
      ago: { days: 1, hours: 7 },
      from: {
        name: "Impôts en ligne",
        address: "code@impots-en-ligne.example",
      },
      to: [DEMO],
      subject: "Your security code",
      text: "Your security code is 482 913. It is valid for 15 minutes.",
      sort: {
        bundle: "account",
        needsYou: false,
        fact: {
          kind: "code",
          code: "482 913",
          expiresAt: { days: 0, time: "08:00" },
        },
      },
    },
  ]),
  thread(37, [
    {
      id: msgId(37, "a"),
      ago: { days: 2, hours: 2 },
      from: { name: "Cloud Nine", address: "billing@cloudnine.example" },
      to: [DEMO],
      subject: "Your Cloud Nine plan renews soon",
      text: "Your 2 TB plan renews automatically in four weeks, for €99.99 a year. Nothing to do if you want to keep it.",
      sort: {
        bundle: "account",
        needsYou: false,
        fact: {
          kind: "renewal",
          title: "Cloud Nine 2 TB plan",
          amount: { amount: 99.99, currency: "EUR" },
          renewsAt: { days: 26 },
        },
        links: [{ action: "manage", url: "https://cloudnine.example/plan" }],
      },
    },
  ]),

  // Money: a bill paid by direct debit, an overdraft to settle, a weekly summary.
  thread(38, [
    {
      id: msgId(38, "a"),
      ago: { hours: 5, minutes: 30 },
      from: {
        name: "Banque du Faubourg",
        address: "alertes@banque-faubourg.example",
      },
      to: [DEMO],
      subject: "Your account is overdrawn",
      text: "Hello,\n\nYour current account ending 4417 shows a balance of −€84.20. Please bring it back above zero by Monday to avoid fees.\n\nBanque du Faubourg",
      unread: true,
      sort: {
        bundle: "money",
        needsYou: true,
        fact: {
          kind: "bill",
          title: "Overdraft to settle",
          amount: { amount: -84.2, currency: "EUR" },
          dueAt: { days: 5 },
          autopay: false,
        },
        links: [
          { action: "open", url: "https://banque-faubourg.example/accounts" },
        ],
      },
    },
  ]),
  thread(39, [
    {
      id: msgId(39, "a"),
      ago: { days: 2, hours: 5 },
      from: {
        name: "Lumière Énergie",
        address: "factures@lumiere-energie.example",
      },
      to: [DEMO],
      subject: "Your November electricity bill",
      text: "Your November bill is €64.20. It will be taken by direct debit on Saturday.",
      sort: {
        bundle: "money",
        needsYou: false,
        fact: {
          kind: "bill",
          title: "Electricity, November",
          amount: { amount: 64.2, currency: "EUR" },
          dueAt: { days: 5 },
          autopay: true,
        },
      },
    },
  ]),
  thread(40, [
    {
      id: msgId(40, "a"),
      ago: { hours: 6 },
      from: { name: "Budgie", address: "weekly@budgie.example" },
      to: [DEMO],
      subject: "Your week: €412 spent",
      text: "23–29 November: €412 spent, most of it on travel (€148.60) and groceries (€96). Total balance across your accounts: €3,240.",
      sort: { bundle: "money", needsYou: false },
      list: {
        listId: "Budgie weekly <weekly.budgie.example>",
        unsubscribe: "<mailto:weekly-off@budgie.example>",
      },
    },
  ]),

  // Purchases: two parcels on their way, a ride receipt.
  thread(41, [
    {
      id: msgId(41, "a"),
      ago: { hours: 1, minutes: 10 },
      from: {
        name: "Papeterie Rive",
        address: "orders@papeterie-rive.example",
      },
      to: [DEMO],
      subject: "Out for delivery: your metronome",
      text: "Your Wittner metronome is out for delivery today with Colis Rapide. Expected before 18:00.",
      unread: true,
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Wittner metronome",
          shop: "Papeterie Rive",
          carrier: "Colis Rapide",
          tracking: "CR44710932",
          step: 3,
          eta: { days: 0, time: "18:00" },
        },
        links: [
          {
            action: "track",
            url: "https://colis-rapide.example/track/CR44710932",
          },
        ],
      },
    },
  ]),
  thread(42, [
    {
      id: msgId(42, "a"),
      ago: { days: 1, hours: 3 },
      from: { name: "Le Bon Voyageur", address: "shop@bon-voyageur.example" },
      to: [DEMO],
      subject: "Shipped: cabin bag, 40 L",
      text: "Good news: your cabin bag (order BV-30412) has shipped. It should reach you on Friday.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Cabin bag, 40 L",
          shop: "Le Bon Voyageur",
          carrier: "Poste Express",
          order: "BV-30412",
          tracking: "PX9921",
          step: 2,
          eta: { days: 3 },
        },
        links: [
          {
            action: "track",
            url: "https://poste-express.example/suivi/PX9921",
          },
        ],
      },
    },
  ]),
  thread(43, [
    {
      id: msgId(43, "a"),
      ago: { hours: 8 },
      from: { name: "Taxi Lune", address: "receipts@taxi-lune.example" },
      to: [DEMO],
      subject: "Your ride this morning",
      text: "Oberkampf → Gare de Lyon, 18 min. Total €21.40.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "receipt",
          amount: { amount: 21.4, currency: "EUR" },
          text: "Ride to Gare de Lyon",
        },
      },
    },
  ]),

  // Reading: newsletters read for what they say.
  thread(44, [
    {
      id: msgId(44, "a"),
      ago: { hours: 4 },
      from: {
        name: "The Slow Pianist",
        address: "letters@slowpianist.example",
      },
      to: [DEMO],
      subject: "Practising less, hearing more",
      text: "This week: why ten slow minutes beat an hour at tempo, and a left-hand exercise for Mendelssohn's Songs without Words.",
      unread: true,
      sort: { bundle: "reading", needsYou: false },
      list: {
        listId: "The Slow Pianist <letters.slowpianist.example>",
        unsubscribe:
          "<mailto:unsubscribe@slowpianist.example?subject=unsubscribe>",
        precedence: "list",
      },
    },
  ]),
  thread(45, [
    {
      id: msgId(45, "a"),
      ago: { days: 1, hours: 1 },
      from: { name: "Le Petit Atlas", address: "hello@petit-atlas.example" },
      to: [DEMO],
      subject: "Lisbon's seven hills, one walk at a time",
      text: "From Graça to Santa Catarina: seven viewpoints, the stairs between them and where to stop for coffee.",
      unread: true,
      sort: { bundle: "reading", needsYou: false },
      list: {
        listId: "Le Petit Atlas <letters.petit-atlas.example>",
        unsubscribe: "<mailto:unsubscribe@petit-atlas.example>",
        precedence: "list",
      },
    },
  ]),

  // Promotional: shops and sales.
  thread(46, [
    {
      id: msgId(46, "a"),
      ago: { hours: 2, minutes: 40 },
      from: { name: "La Boîte à Jeux", address: "news@boite-a-jeux.example" },
      to: [DEMO],
      subject: "Winter sale: 30% off board games with WINTER30",
      text: "Board games and puzzles, 30% off until Monday midnight.",
      unread: true,
      sort: { bundle: "promotional", needsYou: false },
      list: {
        listId: "La Boîte à Jeux <news.boite-a-jeux.example>",
        unsubscribe: "<mailto:stop@boite-a-jeux.example?subject=stop>",
        precedence: "bulk",
      },
    },
  ]),
  thread(47, [
    {
      id: msgId(47, "a"),
      ago: { days: 1, hours: 6 },
      from: { name: "Partition & Co", address: "news@partition-co.example" },
      to: [DEMO],
      subject: "Musicians, this one is for you: up to 50% off print music",
      text: "Cyber week at Partition & Co: urtext editions up to 50% off.",
      unread: true,
      sort: { bundle: "promotional", needsYou: false },
      list: {
        listId: "Partition & Co news <news.partition-co.example>",
        unsubscribe: "<mailto:unsubscribe@partition-co.example>",
        precedence: "bulk",
      },
    },
  ]),

  // Going out: a show to book.
  thread(48, [
    {
      id: msgId(48, "a"),
      ago: { hours: 6, minutes: 30 },
      from: {
        name: "Théâtre du Canal",
        address: "billetterie@theatre-du-canal.example",
      },
      to: [DEMO],
      subject: "Last seats: La Traviata in concert, a week on Saturday",
      text: "A few seats left for La Traviata in concert, a week on Saturday at 20:00. From €29.",
      unread: true,
      sort: {
        bundle: "going-out",
        needsYou: false,
        fact: {
          kind: "offer",
          title: "La Traviata in concert",
          startsAt: { days: 17, time: "20:00" },
          place: "Théâtre du Canal, Paris 10",
          price: "From €29",
          deadline: "Last seats",
        },
        links: [
          { action: "book", url: "https://theatre-du-canal.example/traviata" },
        ],
      },
      list: {
        listId: "Théâtre du Canal <news.theatre-du-canal.example>",
        unsubscribe: "<mailto:desabonnement@theatre-du-canal.example>",
        precedence: "bulk",
      },
    },
  ]),

  // Social: networks and games.
  thread(49, [
    {
      id: msgId(49, "a"),
      ago: { hours: 10 },
      from: { name: "Pixgram", address: "notify@pixgram.example" },
      to: [DEMO],
      subject: "Léa Martin tagged you in 3 photos",
      text: "Léa added photos to the album “Lisbon, the first time”.",
      sort: { bundle: "social", needsYou: false },
      list: {
        unsubscribe: "<mailto:notifications-off@pixgram.example>",
        autoSubmitted: "auto-generated",
      },
    },
  ]),
  thread(50, [
    {
      id: msgId(50, "a"),
      ago: { days: 1, hours: 8 },
      from: { name: "Échecs.club", address: "moves@echecs-club.example" },
      to: [DEMO],
      subject: "Your opponent made a move",
      text: "It's your turn against lucas_92.",
      unread: true,
      sort: { bundle: "social", needsYou: false },
      list: {
        unsubscribe: "<mailto:moves-off@echecs-club.example>",
        autoSubmitted: "auto-generated",
      },
    },
  ]),

  // Updates: services Demo uses, telling about their use of them.
  thread(51, [
    {
      id: msgId(51, "a"),
      ago: { hours: 11 },
      from: {
        name: "Agenda Commun",
        address: "no-reply@agenda-commun.example",
      },
      to: [DEMO],
      subject: "Your calendar export is ready",
      text: "The export you asked for is ready to download for 7 days.",
      sort: { bundle: "updates", needsYou: false },
    },
  ]),

  // Other: mail no bundle fits.
  thread(52, [
    {
      id: msgId(52, "a"),
      ago: { days: 1, hours: 10 },
      from: {
        name: "Mairie du 11e",
        address: "participation@mairie11.example",
      },
      to: [DEMO],
      subject: "Have your say: the new place Léon-Blum",
      text: "Three designs for the square are on show at the town hall until 15 January. Vote online or in person.",
      unread: true,
      sort: { bundle: "other", needsYou: false },
    },
  ]),

  // Deliveries: parcels, each merged from the mails naming its order or
  // tracking number — the metronome's order and shipping mails (above, its
  // carrier's), a pickup, a slot to choose, a receipt to confirm, an order
  // not shipped yet, a late one, and a fake carrier's mail never tracked.
  thread(53, [
    {
      id: msgId(53, "a"),
      ago: { days: 5, hours: 4 },
      from: {
        name: "Papeterie Rive",
        address: "orders@papeterie-rive.example",
      },
      to: [DEMO],
      subject: "Order PR-20817 confirmed",
      text: "Thank you for your order PR-20817: one Wittner metronome (Taktell Piccolo), €54. We'll let you know when it ships.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Wittner metronome (Taktell Piccolo)",
          shop: "Papeterie Rive",
          order: "PR-20817",
          step: 1,
        },
      },
    },
  ]),
  thread(54, [
    {
      id: msgId(54, "a"),
      ago: { days: 2, hours: 7 },
      from: {
        name: "Papeterie Rive",
        address: "orders@papeterie-rive.example",
      },
      to: [DEMO],
      subject: "Your order PR-20817 has shipped",
      text: "Your metronome is on its way with Colis Rapide, tracking number CR44710932. Expected Monday.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Wittner metronome",
          shop: "Papeterie Rive",
          carrier: "Colis Rapide",
          order: "PR-20817",
          tracking: "CR44710932",
          step: 2,
          status: "Handed to Colis Rapide",
        },
        links: [
          {
            action: "track",
            url: "https://colis-rapide.example/track/CR44710932",
          },
        ],
      },
    },
  ]),
  thread(55, [
    {
      id: msgId(55, "a"),
      ago: { days: 1, hours: 2 },
      from: { name: "Point Relais", address: "avis@point-relais.example" },
      to: [DEMO],
      subject: "Your parcel is waiting for you at Tabac du Marché",
      text: "Your Foulée parcel (PR88213045) has arrived at Tabac du Marché, 12 rue de Charonne, 75011 Paris. Bring your pickup code 4821. It is kept until Saturday.",
      unread: true,
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Trail running shoes",
          shop: "Foulée",
          carrier: "Point Relais",
          tracking: "PR88213045",
          step: 3,
          pickup: {
            place: "Tabac du Marché, 12 rue de Charonne, 75011 Paris",
            code: "4821",
            until: { days: 5 },
          },
          note: "Bring an ID along with the code.",
        },
        links: [
          {
            action: "track",
            url: "https://point-relais.example/suivi/PR88213045",
          },
        ],
      },
    },
  ]),
  thread(56, [
    {
      id: msgId(56, "a"),
      ago: { days: 1, hours: 6 },
      from: {
        name: "Transports Durand",
        address: "livraison@transports-durand.example",
      },
      to: [DEMO],
      subject: "Choose a delivery slot for your armchair",
      text: "Your Maison Lin order ML-77120 (linen armchair) is at our depot. Choose a two-hour delivery slot before Thursday, or it will be returned.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Linen armchair",
          shop: "Maison Lin",
          carrier: "Transports Durand",
          order: "ML-77120",
          step: 2,
          status: "At the depot",
          todo: { kind: "slot", by: { days: 3 } },
        },
        links: [
          {
            action: "manage",
            url: "https://transports-durand.example/rdv/ML-77120",
          },
        ],
      },
    },
  ]),
  thread(57, [
    {
      id: msgId(57, "a"),
      ago: { days: 2, hours: 1 },
      from: {
        name: "Brocante en ligne",
        address: "commandes@brocante-en-ligne.example",
      },
      to: [DEMO],
      subject: "Did your record player arrive?",
      text: "Order BL-55091: the seller marked your Dual CS 505 record player as delivered on Tuesday. Check it and confirm receipt so they get paid — or report a problem before Sunday.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Dual CS 505 record player",
          shop: "Brocante en ligne",
          carrier: "Poste Express",
          order: "BL-55091",
          step: 4,
          todo: { kind: "confirm", by: { days: 5 } },
        },
        links: [
          {
            action: "open",
            url: "https://brocante-en-ligne.example/commandes/BL-55091/reception",
          },
        ],
      },
    },
  ]),
  thread(58, [
    {
      id: msgId(58, "a"),
      ago: { days: 3, hours: 5 },
      from: { name: "Lumen Studio", address: "hello@lumen-studio.example" },
      to: [DEMO],
      subject: "Order LS-3392: we're preparing your lamp",
      text: "Good news: our workshop has started on your brass desk lamp (order LS-3392). It is made to order and should reach you in about ten days; we'll send tracking once it ships.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Brass desk lamp",
          shop: "Lumen Studio",
          order: "LS-3392",
          step: 1,
          status: "Made to order",
          eta: { days: 10 },
        },
      },
    },
  ]),
  thread(59, [
    {
      id: msgId(59, "a"),
      ago: { days: 9, hours: 3 },
      from: {
        name: "Maison du Thé",
        address: "expedition@maison-du-the.example",
      },
      to: [DEMO],
      subject: "Your cast-iron teapot is on its way",
      text: "Your order MT-2291 has shipped with Poste Express (PX7734). Expected within three days.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Cast-iron teapot",
          shop: "Maison du Thé",
          carrier: "Poste Express",
          order: "MT-2291",
          tracking: "PX7734",
          step: 2,
          eta: { days: 3 },
        },
        links: [
          {
            action: "track",
            url: "https://poste-express.example/suivi/PX7734",
          },
        ],
      },
    },
  ]),
  thread(60, [
    {
      id: msgId(60, "a"),
      ago: { days: 1, hours: 9 },
      from: {
        name: "Colis Rapide",
        address: "service@colis-rapide-suivi.example",
      },
      to: [DEMO],
      subject: "Your parcel is on hold: €1.99 customs fee",
      text: "Your parcel could not be delivered: a customs fee of €1.99 is unpaid. Pay within 24 hours or it will be returned.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Parcel",
          carrier: "Colis Rapide",
          step: 2,
          impostor: true,
        },
      },
    },
  ]),
  thread(61, [
    {
      id: msgId(61, "a"),
      ago: { days: 4, hours: 2 },
      from: { name: "Poste Express", address: "suivi@poste-express.example" },
      to: [DEMO],
      subject: "Delivered: your parcel PX5108",
      text: "Your Atelier Yoga parcel PX5108 was delivered on Friday at 11:42, left with the concierge.",
      sort: {
        bundle: "purchases",
        needsYou: false,
        fact: {
          kind: "delivery",
          item: "Cork yoga mat",
          shop: "Atelier Yoga",
          carrier: "Poste Express",
          tracking: "PX5108",
          step: 4,
          status: "Left with the concierge",
        },
        links: [
          {
            action: "track",
            url: "https://poste-express.example/suivi/PX5108",
          },
        ],
      },
    },
  ]),
  // The rest of each parcel's way: its order confirmation, the shop
  // preparing it, its shipping notice and the carrier's word, so a parcel's
  // timeline reads as a real one does (the metronome's is above).
  parcelMail(
    62,
    {
      ago: { days: 13, hours: 2 },
      from: ATELIER_LUMIERE,
      subject: "Order AL-1186 confirmed: your photo book",
      text: 'Thank you for your order AL-1186: one large landscape photo book, "Rome & New York", 48 pages, €39. We\'ll start printing it within two days.',
    },
    {
      item: "Photo book: Rome & New York",
      shop: "Atelier Lumière",
      order: "AL-1186",
      step: 1,
    },
  ),
  parcelMail(
    63,
    {
      ago: { days: 10, hours: 5 },
      from: ATELIER_LUMIERE,
      subject: "We're printing your photo book",
      text: 'Your photo book "Rome & New York" (order AL-1186) is at the press. We\'ll let you know as soon as it ships.',
    },
    {
      item: "Photo book: Rome & New York",
      shop: "Atelier Lumière",
      order: "AL-1186",
      step: 1,
      status: "Printing",
    },
  ),
  parcelMail(
    64,
    {
      ago: { days: 5, hours: 3 },
      from: COLIS_RAPIDE,
      subject: "Delivered: parcel CR39205518",
      text: "Your Atelier Lumière parcel CR39205518 (order AL-1186) was delivered today at 10:15, in your letterbox.",
    },
    {
      item: "Parcel",
      shop: "Atelier Lumière",
      carrier: "Colis Rapide",
      order: "AL-1186",
      tracking: "CR39205518",
      step: 4,
      status: "In the letterbox",
    },
    "https://colis-rapide.example/track/CR39205518",
  ),
  parcelMail(
    65,
    {
      ago: { days: 6, hours: 1 },
      from: FOULEE,
      subject: "Order FL-6604 confirmed",
      text: "Thanks for your order FL-6604: one pair of trail running shoes, size 42, €119. Delivery to Tabac du Marché pickup point.",
    },
    {
      item: "Trail running shoes",
      shop: "Foulée",
      order: "FL-6604",
      step: 1,
    },
  ),
  parcelMail(
    66,
    {
      ago: { days: 3, hours: 4 },
      from: FOULEE,
      subject: "Your order FL-6604 has shipped",
      text: "Your trail running shoes are on their way to Tabac du Marché with Point Relais, tracking number PR88213045. We'll tell you when they're ready to collect.",
    },
    {
      item: "Trail running shoes",
      shop: "Foulée",
      carrier: "Point Relais",
      order: "FL-6604",
      tracking: "PR88213045",
      step: 2,
      eta: { days: 2 },
    },
    "https://point-relais.example/suivi/PR88213045",
  ),
  parcelMail(
    67,
    {
      ago: { days: 16, hours: 3 },
      from: MAISON_LIN,
      subject: "Order ML-77120 confirmed: linen armchair",
      text: "Thank you for your order ML-77120: one linen armchair, natural, €640. Each piece is upholstered by hand; we'll write when it leaves our workshop.",
    },
    {
      item: "Linen armchair",
      shop: "Maison Lin",
      order: "ML-77120",
      step: 1,
    },
  ),
  parcelMail(
    68,
    {
      ago: { days: 11, hours: 6 },
      from: MAISON_LIN,
      subject: "We're preparing your armchair",
      text: "Your linen armchair (order ML-77120) is in the workshop: the frame is done and the upholstery starts this week.",
    },
    {
      item: "Linen armchair",
      shop: "Maison Lin",
      order: "ML-77120",
      step: 1,
      status: "In the workshop",
    },
  ),
  parcelMail(
    69,
    {
      ago: { days: 4, hours: 2 },
      from: MAISON_LIN,
      subject: "Your armchair has left our workshop",
      text: "Your linen armchair (order ML-77120) is on its way with Transports Durand. They'll get in touch to book a delivery slot.",
    },
    {
      item: "Linen armchair",
      shop: "Maison Lin",
      carrier: "Transports Durand",
      order: "ML-77120",
      step: 2,
      status: "Handed to Transports Durand",
    },
  ),
  parcelMail(
    70,
    {
      ago: { days: 8, hours: 4 },
      from: BROCANTE,
      subject: "Order BL-55091: you bought a Dual CS 505",
      text: "You bought a Dual CS 505 record player for €85 (order BL-55091). The seller has three days to ship it.",
    },
    {
      item: "Dual CS 505 record player",
      shop: "Brocante en ligne",
      order: "BL-55091",
      step: 1,
    },
  ),
  parcelMail(
    71,
    {
      ago: { days: 5, hours: 8 },
      from: BROCANTE,
      subject: "Order BL-55091 has shipped",
      text: "The seller shipped your Dual CS 505 record player with Poste Express, tracking number PX6650.",
    },
    {
      item: "Dual CS 505 record player",
      shop: "Brocante en ligne",
      carrier: "Poste Express",
      order: "BL-55091",
      tracking: "PX6650",
      step: 2,
      eta: { days: 3 },
    },
    "https://poste-express.example/suivi/PX6650",
  ),
  parcelMail(
    72,
    {
      ago: { days: 2, hours: 9 },
      from: POSTE_EXPRESS,
      subject: "Delivered: your parcel PX6650",
      text: "Your parcel PX6650 was delivered on Tuesday at 14:05, handed to you.",
    },
    {
      item: "Parcel",
      carrier: "Poste Express",
      tracking: "PX6650",
      step: 4,
      status: "Handed to you",
    },
    "https://poste-express.example/suivi/PX6650",
  ),
  parcelMail(
    73,
    {
      ago: { days: 5, hours: 6 },
      from: LUMEN_STUDIO,
      subject: "Order LS-3392 confirmed",
      text: "Thanks for your order LS-3392: one brass desk lamp, €180. We'll let you know when our workshop starts on it.",
    },
    {
      item: "Brass desk lamp",
      shop: "Lumen Studio",
      order: "LS-3392",
      step: 1,
    },
  ),
  parcelMail(
    74,
    {
      ago: { days: 11, hours: 7 },
      from: MAISON_DU_THE,
      subject: "Order MT-2291 confirmed",
      text: "Thank you for your order MT-2291: one cast-iron teapot, 0.8 L, €48. It ships within two days.",
    },
    {
      item: "Cast-iron teapot",
      shop: "Maison du Thé",
      order: "MT-2291",
      step: 1,
    },
  ),
  parcelMail(
    75,
    {
      ago: { days: 2, hours: 5 },
      from: BON_VOYAGEUR,
      subject: "Order BV-30412 confirmed",
      text: "Thanks for your order BV-30412: one cabin bag, 40 L, graphite, €95. It ships tomorrow.",
    },
    {
      item: "Cabin bag, 40 L",
      shop: "Le Bon Voyageur",
      order: "BV-30412",
      step: 1,
    },
  ),
  parcelMail(
    76,
    {
      ago: { days: 8, hours: 2 },
      from: ATELIER_YOGA,
      subject: "Order AY-7781 confirmed",
      text: "Thank you for your order AY-7781: one cork yoga mat, 4 mm, €69.",
    },
    {
      item: "Cork yoga mat",
      shop: "Atelier Yoga",
      order: "AY-7781",
      step: 1,
    },
  ),
  parcelMail(
    77,
    {
      ago: { days: 6, hours: 5 },
      from: ATELIER_YOGA,
      subject: "Your order AY-7781 is on its way",
      text: "Your cork yoga mat has shipped with Poste Express, tracking number PX5108. Expected within two days.",
    },
    {
      item: "Cork yoga mat",
      shop: "Atelier Yoga",
      carrier: "Poste Express",
      order: "AY-7781",
      tracking: "PX5108",
      step: 2,
      eta: { days: 2 },
    },
    "https://poste-express.example/suivi/PX5108",
  ),
];

export const DEMO_MAIL: MailFixture = {
  account: {
    address: DEMO.address,
    displayName: "Demo",
    signature: "Demo\nParis",
  },
  // Colours from the providers' label palette (Gmail's pairs, the ones Mail offers).
  labels: [
    // Normal labels, not bundles: a trip's or the piano's mail stays where
    // its sort puts it (a person's own row, Going out…), as the prototype's.
    { path: "Travel", color: "#4a86e8", bundle: false },
    { path: LISBON, color: "#ffad47" },
    { path: TOKYO, color: "#f691b3" },
    { path: PIANO, color: "#a479e2", bundle: false },
    { path: RECEIPTS, color: "#16a766", bundle: false },
  ],
  threads: THREADS,
};
