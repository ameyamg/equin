import type { DeckDocument } from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import type { QaPayload } from "@plugins/apps/plugins/flashcards/plugins/qa/core";

// Demo's Flashcards: two question & answer decks. "Portuguese for Lisbon" is
// the European Portuguese (never Brazilian) Demo is learning for the spring
// trip to Lisbon — greetings, the café, getting around, numbers and time,
// shopping and eating out — each card the English asked, the Portuguese
// recalled, and a pronunciation hint with a usage note. "World capitals" is a
// geography deck: capitals by continent (the country's flag drawn on reveal)
// and flags by continent (the flag IS the question). Only flags simple
// geometry draws faithfully are drawn — official proportions as the viewBox,
// official colours as literal fills — by the small generators below.

/** One card, checked against the kind's payload type. */
const qa = (card: QaPayload): QaPayload => card;

// ---------------------------------------------------------------------------
// Portuguese for Lisbon
// ---------------------------------------------------------------------------

const GREETINGS: QaPayload[] = [
  qa({
    question: "Hello",
    answer: "Olá",
    explanation:
      'Say "oh-LAH". Fine at any hour and with anyone; often followed by "bom dia" or "boa tarde".',
  }),
  qa({
    question: "Good morning",
    answer: "Bom dia",
    explanation:
      'Say "bong DEE-uh", the "bom" nasal. Used until lunch (around 1 pm), then switch to "boa tarde".',
  }),
  qa({
    question: "Good afternoon",
    answer: "Boa tarde",
    explanation:
      'Say "BOH-uh TARD": in European Portuguese the final e is nearly silent. Used from lunch until dark.',
  }),
  qa({
    question: "Good evening / good night",
    answer: "Boa noite",
    explanation:
      'Say "BOH-uh NOYT". Both a greeting after dark and a goodnight.',
  }),
  qa({
    question: "Thank you (said by a man)",
    answer: "Obrigad<b>o</b>",
    explanation:
      'Say "oh-bree-GAH-doo". It literally means "obliged", so it agrees with the speaker, not the person thanked.',
  }),
  qa({
    question: "Thank you (said by a woman)",
    answer: "Obrigad<b>a</b>",
    explanation:
      'Say "oh-bree-GAH-duh". A woman says obrigada whoever she is thanking. "Muito obrigada" is thank you very much.',
  }),
  qa({
    question: "Please",
    answer: "Por favor",
    explanation:
      'Say "poor fuh-VOR". Put it at the end of a request: "Uma bica, por favor."',
  }),
  qa({
    question: "You're welcome",
    answer: "De nada",
    explanation: 'Say "duh NAH-duh". Literally "of nothing".',
  }),
  qa({
    question: "Excuse me (to get past someone)",
    answer: "Com licença",
    explanation:
      'Say "kong lee-SEN-suh". For squeezing past on a crowded tram or entering a shop; to apologise, say "desculpe".',
  }),
  qa({
    question: "Sorry (apologising, or to get someone's attention)",
    answer: "Desculpe",
    explanation:
      'Say "dush-KOOLP": in Lisbon an s before a consonant sounds like "sh". Also how you call a waiter over.',
  }),
  qa({
    question: "Do you speak English?",
    answer: "Fala inglês?",
    explanation:
      'Say "FAH-luh eeng-GLESH". The polite form, to anyone you don\'t know; the final s is a "sh".',
  }),
  qa({
    question: "I don't understand",
    answer: "Não percebo",
    explanation:
      'Say "nowng pur-SAY-boo", the "não" nasal. Percebo is the Portugal word; Brazilians say "não entendo".',
  }),
  qa({
    question: "See you later / bye",
    answer: "Até logo",
    explanation:
      'Say "uh-TEH LAW-goo". The everyday goodbye; "adeus" sounds more final, and friends often just say "tchau".',
  }),
];

const CAFE: QaPayload[] = [
  qa({
    question: "An espresso (the Lisbon word)",
    answer: "Uma bica",
    explanation:
      'Say "OO-muh BEE-kuh". Lisbon\'s name for a short black coffee; elsewhere in Portugal ask for "um café".',
  }),
  qa({
    question: "A custard tart",
    answer: "Um pastel de nata",
    explanation:
      'Say "oong push-TEL duh NAH-tuh". Plural: pastéis de nata. Eaten warm, dusted with canela (cinnamon) and açúcar (sugar).',
  }),
  qa({
    question: "A milky coffee served in a tall glass",
    answer: "Um galão",
    explanation:
      'Say "oong guh-LOWNG", nasal at the end. A breakfast drink, mostly milk with a little espresso.',
  }),
  qa({
    question: "An espresso with a drop of milk",
    answer: "Um pingo",
    explanation:
      'Say "oong PEEN-goo". The Lisbon word ("pingo" means a drop); in Porto it is a "garoto".',
  }),
  qa({
    question: "A small draught beer",
    answer: "Uma imperial",
    explanation:
      'Say "OO-muh eem-puh-ree-AL". Lisbon\'s word for a small glass of draught beer; Porto calls it a "fino".',
  }),
  qa({
    question: "A glass of water",
    answer: "Um copo de água",
    explanation:
      'Say "oong KOH-poo duh AH-gwuh". The waiter may ask "fresca ou natural?" — cold or room temperature.',
  }),
  qa({
    question: "Still or sparkling?",
    answer: "Sem gás ou com gás?",
    explanation:
      'Say "sayng GASH oh kong GASH". What you will be asked when you order water.',
  }),
  qa({
    question: "I'd like… (ordering politely)",
    answer: "Queria…",
    explanation:
      'Say "kuh-REE-uh". Softer than "quero" (I want) and what Lisboetas actually say at the counter.',
  }),
  qa({
    question: "A toasted ham and cheese sandwich",
    answer: "Uma tosta mista",
    explanation:
      'Say "OO-muh TOSH-tuh MEESH-tuh". The standard café snack, on every menu.',
  }),
  qa({
    question: "The bill, please",
    answer: "A conta, por favor",
    explanation:
      'Say "uh KON-tuh, poor fuh-VOR". At a café counter you usually pay at the till on the way out.',
  }),
  qa({
    question: "Can I pay by card?",
    answer: "Posso pagar com cartão?",
    explanation:
      'Say "POH-soo puh-GAR kong kur-TOWNG". Small cafés sometimes take only cash or MB Way.',
  }),
];

const GETTING_AROUND: QaPayload[] = [
  qa({
    question: "Where is…? (a place)",
    answer: "Onde fica…?",
    explanation:
      'Say "OND FEE-kuh". For places that don\'t move: "Onde fica o Castelo?" For people and things, "onde está".',
  }),
  qa({
    question: "Where is the metro station?",
    answer: "Onde fica a estação de metro?",
    explanation:
      'Say "OND FEE-kuh uh shtuh-SOWNG duh MEH-troo". The first e of estação almost disappears.',
  }),
  qa({
    question: "The tram",
    answer: "O elétrico",
    explanation:
      'Say "oo ee-LEH-tree-koo". The famous yellow 28 is "o elétrico vinte e oito". Brazilians say "bonde".',
  }),
  qa({
    question: "The bus",
    answer: "O autocarro",
    explanation:
      'Say "oo ow-toh-KAH-roo". The Portugal word; "ônibus" is Brazilian and marks you as learning from the wrong side of the Atlantic.',
  }),
  qa({
    question: "The bus or tram stop",
    answer: "A paragem",
    explanation:
      'Say "uh puh-RAH-zhayng". "Próxima paragem" is next stop. Brazilians say "ponto".',
  }),
  qa({
    question: "The train station",
    answer: "A estação de comboios",
    explanation:
      'Say "uh shtuh-SOWNG duh kom-BOY-oosh". Trains to Sintra leave from Rossio, to Cascais from Cais do Sodré.',
  }),
  qa({
    question: "A ticket",
    answer: "Um bilhete",
    explanation:
      'Say "oong bee-LYET". "Um bilhete para Sintra" is a ticket to Sintra.',
  }),
  qa({
    question: "On the left / on the right",
    answer: "À esquerda / à direita",
    explanation:
      'Say "ah shkehr-duh / ah dee-RAY-tuh". Direita is right — easy to mix up with "direto" (straight).',
  }),
  qa({
    question: "Straight ahead",
    answer: "Sempre em frente",
    explanation:
      'Say "SEMP-ruh ayng FRENT". Literally "always in front" — the answer to most directions in the Baixa.',
  }),
  qa({
    question: "Is it far?",
    answer: "É longe?",
    explanation:
      'Say "eh LONZH". The hoped-for answer: "é perto" (it\'s near) — though in Lisbon near can still mean uphill.',
  }),
  qa({
    question: "The viewpoint (over the city)",
    answer: "O miradouro",
    explanation:
      "Say \"oo mee-ruh-DOH-roo\". Lisbon's lookouts, like the Miradouro de Santa Luzia on the 28's route.",
  }),
  qa({
    question: "Where is the toilet?",
    answer: "Onde fica a casa de banho?",
    explanation:
      'Say "OND FEE-kuh uh KAH-zuh duh BUH-nyoo". The Portugal word; "banheiro" is Brazilian.',
  }),
];

const NUMBERS_AND_TIME: QaPayload[] = [
  qa({
    question: "One, two, three",
    answer: "Um (uma), dois (duas), três",
    explanation:
      'Say "oong, doysh, tresh". One and two change with the noun: uma bica, duas bicas.',
  }),
  qa({
    question: "Ten",
    answer: "Dez",
    explanation: 'Say "desh". The final z sounds like "sh".',
  }),
  qa({
    question: "Twenty-eight (as in tram 28)",
    answer: "Vinte e oito",
    explanation:
      'Say "VEENT ee OY-too". Tens and units are joined by "e" (and): vinte e um, trinta e cinco.',
  }),
  qa({
    question: "A hundred",
    answer: "Cem",
    explanation:
      'Say "sayng". Exactly 100 is cem; above it, "cento e…": cento e vinte is 120.',
  }),
  qa({
    question: "How much is it?",
    answer: "Quanto custa?",
    explanation:
      'Say "KWAN-too KOOSH-tuh". For several things: "quanto é?" (how much is it all?).',
  }),
  qa({
    question: "Two euros fifty",
    answer: "Dois euros e cinquenta",
    explanation:
      'Say "doysh EW-roosh ee seeng-KWEN-tuh". The cents follow "e", and "cêntimos" is usually dropped.',
  }),
  qa({
    question: "What time is it?",
    answer: "Que horas são?",
    explanation: 'Say "kuh OR-ush sowng". The h is silent.',
  }),
  qa({
    question: "It's three o'clock",
    answer: "São três horas",
    explanation:
      'Say "sowng tresh OR-ush". Plural for every hour but one: "é uma hora" (it\'s one o\'clock).',
  }),
  qa({
    question: "Half past two",
    answer: "Duas e meia",
    explanation:
      'Say "DOO-ush ee MAY-uh". Hours are feminine (horas), so two is "duas"; a quarter past is "e um quarto".',
  }),
  qa({
    question: "Today / tomorrow",
    answer: "Hoje / amanhã",
    explanation: 'Say "OHZH / ah-muh-NYANG". Yesterday is "ontem".',
  }),
  qa({
    question: "Monday",
    answer: "Segunda-feira",
    explanation:
      'Say "suh-GOON-duh FAY-ruh". Weekdays are numbered from Sunday (domingo): Monday is the "second", Friday sexta-feira; Saturday is sábado.',
  }),
];

const SHOPPING_AND_EATING_OUT: QaPayload[] = [
  qa({
    question: "A table for two, please",
    answer: "Uma mesa para dois, por favor",
    explanation:
      'Say "OO-muh MAY-zuh PAH-ruh doysh". Two women say "para duas".',
  }),
  qa({
    question: "The menu",
    answer: "A ementa",
    explanation:
      'Say "uh ee-MEN-tuh". The Portugal word (Brazil says "cardápio"); "a carta" also works.',
  }),
  qa({
    question: "The dish of the day",
    answer: "O prato do dia",
    explanation:
      'Say "oo PRAH-too doo DEE-uh". The cheap, good lunch at a tasca, often chalked on a board.',
  }),
  qa({
    question: "The bread, olives and cheese put on the table before you order",
    answer: "O couvert",
    explanation:
      'Say "oo koo-VAIR". Not free: it is charged if you eat it. Send it back politely with "não, obrigado".',
  }),
  qa({
    question: "Grilled sardines",
    answer: "Sardinhas assadas",
    explanation:
      'Say "sur-DEE-nyush uh-SAH-dush". Lisbon\'s June dish, grilled in the street for the Santo António festival.',
  }),
  qa({
    question: "Salt cod",
    answer: "Bacalhau",
    explanation:
      'Say "buh-kuh-LYOW". Portugal\'s national fish, cooked "a thousand ways" — try bacalhau à Brás.',
  }),
  qa({
    question: "A glass of red wine",
    answer: "Um copo de vinho tinto",
    explanation:
      'Say "oong KOH-poo duh VEE-nyoo TEEN-too". Red wine is "tinto", never "vermelho"; white is "branco".',
  }),
  qa({
    question: "It was delicious",
    answer: "Estava delicioso",
    explanation:
      'Say "shtah-vuh duh-lee-see-OH-zoo". What to tell the waiter as the plates go back.',
  }),
  qa({
    question: "Just looking, thanks",
    answer: "Estou só a ver, obrigado",
    explanation:
      'Say "shtoh SAW uh VAIR". Portugal says "estar a" + verb for doing something now; Brazil says "estou só olhando".',
  }),
  qa({
    question: "Can I try it on?",
    answer: "Posso experimentar?",
    explanation:
      'Say "POH-soo shpuh-ree-men-TAR". Experimentar is to try on — or to taste.',
  }),
  qa({
    question: "A bag",
    answer: "Um saco",
    explanation:
      'Say "oong SAH-koo". At the till: "Quer saco?" (do you want a bag?) — they cost a few cents.',
  }),
];

export const PORTUGUESE_DECK: { name: string; document: DeckDocument } = {
  name: "Portuguese for Lisbon",
  document: {
    sections: [
      {
        title: "Greetings & politeness",
        example:
          "Bom dia! Desculpe, fala inglês? — Good morning! Excuse me, do you speak English?",
        notes:
          "Lisbon is polite and a little formal: greet before you ask, and thank with obrigado or obrigada depending on who you are.",
        cards: GREETINGS,
      },
      {
        title: "At the café",
        example:
          "Queria uma bica e um pastel de nata, por favor. — I'd like an espresso and a custard tart, please.",
        notes:
          "Coffee is drunk standing at the counter, fast and cheap. Lisbon has its own words for it: a bica, a pingo, a galão.",
        cards: CAFE,
      },
      {
        title: "Getting around",
        example:
          "Desculpe, onde fica a paragem do elétrico 28? — Excuse me, where is the stop for tram 28?",
        notes:
          "Portugal and Brazil name transport differently: in Lisbon it is autocarro, comboio, elétrico and paragem.",
        cards: GETTING_AROUND,
      },
      {
        title: "Numbers & time",
        example:
          "São duas e meia. Quanto custa o bilhete? — It's half past two. How much is the ticket?",
        notes:
          "One and two have feminine forms (uma, duas), which you need for the hours: são duas horas.",
        cards: NUMBERS_AND_TIME,
      },
      {
        title: "Shopping & eating out",
        example:
          "Uma mesa para dois, por favor. Qual é o prato do dia? — A table for two, please. What's the dish of the day?",
        notes:
          "Lunch is the big meal, from about 1 pm; dinner rarely starts before 8. Whatever lands on the table before you order is charged if eaten.",
        cards: SHOPPING_AND_EATING_OUT,
      },
    ],
  },
};

// ---------------------------------------------------------------------------
// Flags: small generators over official proportions and colours
// ---------------------------------------------------------------------------

/** A number as the SVG writes it: at most two decimals. */
const n = (v: number): string => String(Math.round(v * 100) / 100);

const svg = (w: number, h: number, body: string): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n(w)} ${n(h)}">${body}</svg>`;

const rect = (x: number, y: number, w: number, h: number, fill: string) =>
  `<rect x="${n(x)}" y="${n(y)}" width="${n(w)}" height="${n(h)}" fill="${fill}"/>`;

const circle = (cx: number, cy: number, r: number, fill: string) =>
  `<circle cx="${n(cx)}" cy="${n(cy)}" r="${n(r)}" fill="${fill}"/>`;

/** Stripes as [colour, weight] pairs, across the flag's height or width. */
type Band = readonly [colour: string, weight: number];

/** Horizontal stripes, top to bottom, sized by their weights. */
function horizontalBands(w: number, h: number, bands: readonly Band[]): string {
  const total = bands.reduce((s, [, weight]) => s + weight, 0);
  let y = 0;
  return bands
    .map(([colour, weight]) => {
      const height = (h * weight) / total;
      const r = rect(0, y, w, height, colour);
      y += height;
      return r;
    })
    .join("");
}

/** Vertical stripes, hoist to fly, sized by their weights. */
function verticalBands(w: number, h: number, bands: readonly Band[]): string {
  const total = bands.reduce((s, [, weight]) => s + weight, 0);
  let x = 0;
  return bands
    .map(([colour, weight]) => {
      const width = (w * weight) / total;
      const r = rect(x, 0, width, h, colour);
      x += width;
      return r;
    })
    .join("");
}

const horizontalFlag = (w: number, h: number, bands: readonly Band[]) =>
  svg(w, h, horizontalBands(w, h, bands));

const verticalFlag = (w: number, h: number, bands: readonly Band[]) =>
  svg(w, h, verticalBands(w, h, bands));

/** One arm pair of a Nordic cross: the vertical bar at x, the horizontal at y, t thick. */
type CrossBar = { colour: string; x: number; y: number; t: number };

/** A Nordic cross flag: a field and one or two crosses drawn over it, outer first. */
function nordicCross(
  w: number,
  h: number,
  field: string,
  crosses: readonly CrossBar[],
) {
  return svg(
    w,
    h,
    rect(0, 0, w, h, field) +
      crosses
        .map(
          (c) =>
            rect(c.x, 0, c.t, h, c.colour) + rect(0, c.y, w, c.t, c.colour),
        )
        .join(""),
  );
}

/**
 * A five-pointed star's ten vertices around (cx, cy), outer radius r. With
 * `towards`, one point aims at that point; otherwise one points straight up.
 */
function starPoints(
  cx: number,
  cy: number,
  r: number,
  towards?: { x: number; y: number },
) {
  const inner = r * (Math.sin(Math.PI / 10) / Math.sin((3 * Math.PI) / 10));
  const first =
    towards === undefined
      ? -Math.PI / 2
      : Math.atan2(towards.y - cy, towards.x - cx);
  const points: string[] = [];
  for (let k = 0; k < 10; k++) {
    const angle = first + (k * Math.PI) / 5;
    const radius = k % 2 === 0 ? r : inner;
    points.push(
      `${n(cx + radius * Math.cos(angle))},${n(cy + radius * Math.sin(angle))}`,
    );
  }
  return points.join(" ");
}

const star = (
  cx: number,
  cy: number,
  r: number,
  fill: string,
  towards?: { x: number; y: number },
) => `<polygon points="${starPoints(cx, cy, r, towards)}" fill="${fill}"/>`;

/** USA, 19:10 (in thousandths of the height): 13 stripes, 50 stars in 9 rows of 6 and 5. */
function usaFlag(): string {
  const W = 1900;
  const H = 1000;
  const stripe = H / 13;
  let body = rect(0, 0, W, H, "#B22234");
  for (let k = 1; k < 13; k += 2)
    body += rect(0, k * stripe, W, stripe, "#FFFFFF");
  body += rect(0, 0, 760, 7 * stripe, "#3C3B6E");
  const stars: string[] = [];
  for (let row = 0; row < 9; row++) {
    const even = row % 2 === 0;
    for (let col = 0; col < (even ? 6 : 5); col++) {
      const x = 63 * (even ? 2 * col + 1 : 2 * col + 2);
      stars.push(`<polygon points="${starPoints(x, 54 * (row + 1), 30.8)}"/>`);
    }
  }
  return svg(W, H, `${body}<g fill="#FFFFFF">${stars.join("")}</g>`);
}

/** China, 3:2 on a 30 × 20 grid: the big star, and four small ones each pointing at it. */
function chinaFlag(): string {
  const big = { x: 5, y: 5 };
  const yellow = "#FFFF00";
  const small = [
    [10, 2],
    [12, 4],
    [12, 7],
    [10, 9],
  ] as const;
  return svg(
    30,
    20,
    rect(0, 0, 30, 20, "#EE1C25") +
      star(big.x, big.y, 3, yellow) +
      small.map(([x, y]) => star(x, y, 1, yellow, big)).join(""),
  );
}

/**
 * Turkey, 3:2, in hundredths of the height G = 600 (the flag law's
 * construction): outer crescent circle at G/2 from the hoist, diameter G/2;
 * inner circle G/16 further, diameter 2G/5; the star's circle (diameter G/4)
 * starts G/3 past the inner circle's hoist edge, one point towards the hoist.
 */
function turkeyFlag(): string {
  const red = "#E30A17";
  const white = "#FFFFFF";
  const G = 600;
  const outerX = G / 2;
  const innerX = outerX + G / 16;
  const innerR = G / 5;
  const starR = G / 8;
  const starX = innerX - innerR + G / 3 + starR;
  return svg(
    900,
    600,
    rect(0, 0, 900, 600, red) +
      circle(outerX, 300, G / 4, white) +
      circle(innerX, 300, innerR, red) +
      star(starX, 300, starR, white, { x: 0, y: 300 }),
  );
}

/** Greece, 3:2 on a 27 × 18 grid: nine stripes, a white cross in a 5-stripe blue canton. */
function greeceFlag(): string {
  const blue = "#0D5EAF";
  const white = "#FFFFFF";
  let body = rect(0, 0, 27, 18, blue);
  for (let k = 1; k < 9; k += 2) body += rect(0, k * 2, 27, 2, white);
  body +=
    rect(0, 0, 10, 10, blue) +
    rect(4, 0, 2, 10, white) +
    rect(0, 4, 10, 2, white);
  return svg(27, 18, body);
}

type Flag = { svg: string; alt: string };

/** Every flag drawn, by country. */
const FLAGS = {
  // Europe
  France: {
    svg: verticalFlag(900, 600, [
      ["#0055A4", 1],
      ["#FFFFFF", 1],
      ["#EF4135", 1],
    ]),
    alt: "Flag of France: vertical blue, white and red stripes",
  },
  Italy: {
    svg: verticalFlag(900, 600, [
      ["#009246", 1],
      ["#FFFFFF", 1],
      ["#CE2B37", 1],
    ]),
    alt: "Flag of Italy: vertical green, white and red stripes",
  },
  Germany: {
    svg: horizontalFlag(1000, 600, [
      ["#000000", 1],
      ["#DD0000", 1],
      ["#FFCE00", 1],
    ]),
    alt: "Flag of Germany: horizontal black, red and gold stripes",
  },
  Ireland: {
    svg: verticalFlag(1200, 600, [
      ["#169B62", 1],
      ["#FFFFFF", 1],
      ["#FF883E", 1],
    ]),
    alt: "Flag of Ireland: vertical green, white and orange stripes",
  },
  Belgium: {
    svg: verticalFlag(900, 780, [
      ["#000000", 1],
      ["#FDDA24", 1],
      ["#EF3340", 1],
    ]),
    alt: "Flag of Belgium: vertical black, yellow and red stripes, nearly square",
  },
  Netherlands: {
    svg: horizontalFlag(900, 600, [
      ["#AE1C28", 1],
      ["#FFFFFF", 1],
      ["#21468B", 1],
    ]),
    alt: "Flag of the Netherlands: horizontal red, white and blue stripes",
  },
  Austria: {
    svg: horizontalFlag(900, 600, [
      ["#C8102E", 1],
      ["#FFFFFF", 1],
      ["#C8102E", 1],
    ]),
    alt: "Flag of Austria: horizontal red, white and red stripes",
  },
  Poland: {
    svg: horizontalFlag(800, 500, [
      ["#FFFFFF", 1],
      ["#DC143C", 1],
    ]),
    alt: "Flag of Poland: white over red",
  },
  Ukraine: {
    svg: horizontalFlag(900, 600, [
      ["#0057B7", 1],
      ["#FFD700", 1],
    ]),
    alt: "Flag of Ukraine: blue over yellow",
  },
  Russia: {
    svg: horizontalFlag(900, 600, [
      ["#FFFFFF", 1],
      ["#0039A6", 1],
      ["#D52B1E", 1],
    ]),
    alt: "Flag of Russia: horizontal white, blue and red stripes",
  },
  Hungary: {
    svg: horizontalFlag(1200, 600, [
      ["#CD2A3E", 1],
      ["#FFFFFF", 1],
      ["#436F4D", 1],
    ]),
    alt: "Flag of Hungary: horizontal red, white and green stripes",
  },
  Estonia: {
    svg: horizontalFlag(1100, 700, [
      ["#0072CE", 1],
      ["#000000", 1],
      ["#FFFFFF", 1],
    ]),
    alt: "Flag of Estonia: horizontal blue, black and white stripes",
  },
  Lithuania: {
    svg: horizontalFlag(1000, 600, [
      ["#FDB913", 1],
      ["#006A44", 1],
      ["#C1272D", 1],
    ]),
    alt: "Flag of Lithuania: horizontal yellow, green and red stripes",
  },
  Sweden: {
    svg: nordicCross(16, 10, "#006AA7", [
      { colour: "#FECC00", x: 5, y: 4, t: 2 },
    ]),
    alt: "Flag of Sweden: a yellow Nordic cross on blue",
  },
  Norway: {
    svg: nordicCross(22, 16, "#BA0C2F", [
      { colour: "#FFFFFF", x: 6, y: 6, t: 4 },
      { colour: "#00205B", x: 7, y: 7, t: 2 },
    ]),
    alt: "Flag of Norway: a blue Nordic cross edged in white on red",
  },
  Denmark: {
    svg: nordicCross(37, 28, "#C8102E", [
      { colour: "#FFFFFF", x: 12, y: 12, t: 4 },
    ]),
    alt: "Flag of Denmark: a white Nordic cross on red",
  },
  Finland: {
    svg: nordicCross(18, 11, "#FFFFFF", [
      { colour: "#002F6C", x: 5, y: 4, t: 3 },
    ]),
    alt: "Flag of Finland: a blue Nordic cross on white",
  },
  Iceland: {
    svg: nordicCross(25, 18, "#02529C", [
      { colour: "#FFFFFF", x: 7, y: 7, t: 4 },
      { colour: "#DC1E35", x: 8, y: 8, t: 2 },
    ]),
    alt: "Flag of Iceland: a red Nordic cross edged in white on blue",
  },
  Switzerland: {
    svg: svg(
      32,
      32,
      rect(0, 0, 32, 32, "#DA291C") +
        rect(13, 6, 6, 20, "#FFFFFF") +
        rect(6, 13, 20, 6, "#FFFFFF"),
    ),
    alt: "Flag of Switzerland: a white cross on a square red field",
  },
  Greece: {
    svg: greeceFlag(),
    alt: "Flag of Greece: nine blue and white stripes, a white cross on a blue square in the corner",
  },
  // Asia
  Japan: {
    svg: svg(
      900,
      600,
      rect(0, 0, 900, 600, "#FFFFFF") + circle(450, 300, 180, "#BC002D"),
    ),
    alt: "Flag of Japan: a red disc on white",
  },
  China: {
    svg: chinaFlag(),
    alt: "Flag of China: one large and four small yellow stars on red",
  },
  Vietnam: {
    svg: svg(
      30,
      20,
      rect(0, 0, 30, 20, "#DA251D") + star(15, 10, 6, "#FFFF00"),
    ),
    alt: "Flag of Vietnam: a yellow star on red",
  },
  Thailand: {
    svg: horizontalFlag(900, 600, [
      ["#A51931", 1],
      ["#F4F5F8", 1],
      ["#2D2A4A", 2],
      ["#F4F5F8", 1],
      ["#A51931", 1],
    ]),
    alt: "Flag of Thailand: red, white, a double-width blue, white and red stripes",
  },
  Indonesia: {
    svg: horizontalFlag(900, 600, [
      ["#CE1126", 1],
      ["#FFFFFF", 1],
    ]),
    alt: "Flag of Indonesia: red over white",
  },
  Bangladesh: {
    svg: svg(
      1000,
      600,
      rect(0, 0, 1000, 600, "#006A4E") + circle(450, 300, 200, "#F42A41"),
    ),
    alt: "Flag of Bangladesh: a red disc, set towards the hoist, on green",
  },
  Laos: {
    svg: svg(
      900,
      600,
      horizontalBands(900, 600, [
        ["#CE1126", 1],
        ["#002868", 2],
        ["#CE1126", 1],
      ]) + circle(450, 300, 120, "#FFFFFF"),
    ),
    alt: "Flag of Laos: a white disc on a blue band between two red stripes",
  },
  Turkey: {
    svg: turkeyFlag(),
    alt: "Flag of Turkey: a white crescent and star on red",
  },
  // Africa
  Nigeria: {
    svg: verticalFlag(1200, 600, [
      ["#008751", 1],
      ["#FFFFFF", 1],
      ["#008751", 1],
    ]),
    alt: "Flag of Nigeria: vertical green, white and green stripes",
  },
  Botswana: {
    svg: horizontalFlag(36, 24, [
      ["#75AADB", 9],
      ["#FFFFFF", 1],
      ["#000000", 4],
      ["#FFFFFF", 1],
      ["#75AADB", 9],
    ]),
    alt: "Flag of Botswana: light blue with a black stripe edged in white across the middle",
  },
  Mali: {
    svg: verticalFlag(900, 600, [
      ["#14B53A", 1],
      ["#FCD116", 1],
      ["#CE1126", 1],
    ]),
    alt: "Flag of Mali: vertical green, yellow and red stripes",
  },
  Mauritius: {
    svg: horizontalFlag(900, 600, [
      ["#EA2839", 1],
      ["#1A206D", 1],
      ["#FFD500", 1],
      ["#00A551", 1],
    ]),
    alt: "Flag of Mauritius: horizontal red, blue, yellow and green stripes",
  },
  Gabon: {
    svg: horizontalFlag(800, 600, [
      ["#009E60", 1],
      ["#FCD116", 1],
      ["#3A75C4", 1],
    ]),
    alt: "Flag of Gabon: horizontal green, yellow and blue stripes",
  },
  // Americas
  "United States": {
    svg: usaFlag(),
    alt: "Flag of the United States: thirteen red and white stripes, fifty white stars on a blue canton",
  },
  Colombia: {
    svg: horizontalFlag(900, 600, [
      ["#FCD116", 2],
      ["#003893", 1],
      ["#CE1126", 1],
    ]),
    alt: "Flag of Colombia: a wide yellow stripe over blue and red",
  },
  Chile: {
    svg: svg(
      1500,
      1000,
      rect(0, 0, 1500, 500, "#FFFFFF") +
        rect(0, 500, 1500, 500, "#D52B1E") +
        rect(0, 0, 500, 500, "#0039A6") +
        star(250, 250, 125, "#FFFFFF"),
    ),
    alt: "Flag of Chile: white over red, a white star on a blue square in the corner",
  },
  Peru: {
    svg: verticalFlag(900, 600, [
      ["#D91023", 1],
      ["#FFFFFF", 1],
      ["#D91023", 1],
    ]),
    alt: "Flag of Peru: vertical red, white and red stripes",
  },
  // Oceania
  Palau: {
    svg: svg(
      800,
      500,
      rect(0, 0, 800, 500, "#4AADD6") + circle(350, 250, 150, "#FFDE00"),
    ),
    alt: "Flag of Palau: a yellow disc, set towards the hoist, on light blue",
  },
} satisfies Record<string, Flag>;

type FlagCountry = keyof typeof FLAGS;

// ---------------------------------------------------------------------------
// World capitals
// ---------------------------------------------------------------------------

type Continent = "Europe" | "Asia" | "Africa" | "Americas" | "Oceania";
const CONTINENTS: readonly Continent[] = [
  "Europe",
  "Asia",
  "Africa",
  "Americas",
  "Oceania",
];

/** A country, its capital, and a note when the capital is a common trap. */
type Capital = {
  country: string;
  capital: string;
  continent: Continent;
  note?: string;
};

const CAPITALS: readonly Capital[] = [
  { continent: "Europe", country: "Portugal", capital: "Lisbon" },
  { continent: "Europe", country: "Spain", capital: "Madrid" },
  { continent: "Europe", country: "the United Kingdom", capital: "London" },
  { continent: "Europe", country: "France", capital: "Paris" },
  { continent: "Europe", country: "Italy", capital: "Rome" },
  { continent: "Europe", country: "Germany", capital: "Berlin" },
  { continent: "Europe", country: "Ireland", capital: "Dublin" },
  { continent: "Europe", country: "Belgium", capital: "Brussels" },
  {
    continent: "Europe",
    country: "the Netherlands",
    capital: "Amsterdam",
    note: "Amsterdam is the capital by the constitution; the government and parliament sit in The Hague.",
  },
  { continent: "Europe", country: "Austria", capital: "Vienna" },
  { continent: "Europe", country: "Poland", capital: "Warsaw" },
  { continent: "Europe", country: "Ukraine", capital: "Kyiv" },
  { continent: "Europe", country: "Sweden", capital: "Stockholm" },
  { continent: "Europe", country: "Norway", capital: "Oslo" },
  { continent: "Europe", country: "Denmark", capital: "Copenhagen" },
  { continent: "Europe", country: "Finland", capital: "Helsinki" },
  { continent: "Europe", country: "Iceland", capital: "Reykjavík" },
  {
    continent: "Europe",
    country: "Switzerland",
    capital: "Bern",
    note: "Not Zurich or Geneva: Bern is the federal city, where the government sits.",
  },
  { continent: "Europe", country: "Greece", capital: "Athens" },
  { continent: "Europe", country: "Hungary", capital: "Budapest" },
  { continent: "Asia", country: "Japan", capital: "Tokyo" },
  { continent: "Asia", country: "China", capital: "Beijing" },
  { continent: "Asia", country: "South Korea", capital: "Seoul" },
  { continent: "Asia", country: "India", capital: "New Delhi" },
  { continent: "Asia", country: "Thailand", capital: "Bangkok" },
  {
    continent: "Asia",
    country: "Vietnam",
    capital: "Hanoi",
    note: "Not Ho Chi Minh City (Saigon), the largest city: Hanoi, in the north.",
  },
  {
    continent: "Asia",
    country: "Indonesia",
    capital: "Jakarta",
    note: "A new capital, Nusantara on Borneo, is being built, but Jakarta remains the capital for now.",
  },
  { continent: "Asia", country: "Bangladesh", capital: "Dhaka" },
  {
    continent: "Asia",
    country: "Turkey",
    capital: "Ankara",
    note: "Not Istanbul, the largest city: Ankara has been the capital since 1923.",
  },
  { continent: "Africa", country: "Egypt", capital: "Cairo" },
  {
    continent: "Africa",
    country: "Morocco",
    capital: "Rabat",
    note: "Not Casablanca or Marrakesh: Rabat, on the Atlantic coast.",
  },
  { continent: "Africa", country: "Kenya", capital: "Nairobi" },
  {
    continent: "Africa",
    country: "Nigeria",
    capital: "Abuja",
    note: "Not Lagos, the largest city: Abuja has been the capital since 1991.",
  },
  {
    continent: "Africa",
    country: "South Africa",
    capital: "Pretoria",
    note: "South Africa has three: Pretoria (government), Cape Town (parliament) and Bloemfontein (courts).",
  },
  { continent: "Africa", country: "Ethiopia", capital: "Addis Ababa" },
  { continent: "Africa", country: "Botswana", capital: "Gaborone" },
  {
    continent: "Americas",
    country: "the United States",
    capital: "Washington, D.C.",
  },
  {
    continent: "Americas",
    country: "Canada",
    capital: "Ottawa",
    note: "Not Toronto or Montreal: Ottawa, in Ontario on the border with Quebec.",
  },
  { continent: "Americas", country: "Mexico", capital: "Mexico City" },
  {
    continent: "Americas",
    country: "Brazil",
    capital: "Brasília",
    note: "Not Rio de Janeiro: Brasília, a planned city, has been the capital since 1960.",
  },
  { continent: "Americas", country: "Argentina", capital: "Buenos Aires" },
  { continent: "Americas", country: "Chile", capital: "Santiago" },
  { continent: "Americas", country: "Colombia", capital: "Bogotá" },
  { continent: "Americas", country: "Peru", capital: "Lima" },
  {
    continent: "Oceania",
    country: "Australia",
    capital: "Canberra",
    note: "Not Sydney or Melbourne: Canberra was built as a compromise between the two.",
  },
  {
    continent: "Oceania",
    country: "New Zealand",
    capital: "Wellington",
    note: "Not Auckland, the largest city: Wellington, at the south of the North Island.",
  },
  { continent: "Oceania", country: "Fiji", capital: "Suva" },
];

/** The drawn flag of a country, when there is one ("the Netherlands" → Netherlands). */
const flagOf = (country: string): Flag | undefined =>
  (FLAGS as Record<string, Flag>)[country.replace(/^the /, "")];

const capitalCard = (c: Capital): QaPayload => {
  const flag = flagOf(c.country);
  return qa({
    question: `Capital of ${c.country}?`,
    answer: c.capital,
    ...(flag === undefined ? {} : { figure: { ...flag, side: "answer" } }),
    ...(c.note === undefined ? {} : { explanation: c.note }),
  });
};

/** The continent each drawn flag is asked under. */
const FLAG_CONTINENT: Record<FlagCountry, Continent> = {
  France: "Europe",
  Italy: "Europe",
  Germany: "Europe",
  Ireland: "Europe",
  Belgium: "Europe",
  Netherlands: "Europe",
  Austria: "Europe",
  Poland: "Europe",
  Ukraine: "Europe",
  Russia: "Europe",
  Hungary: "Europe",
  Estonia: "Europe",
  Lithuania: "Europe",
  Sweden: "Europe",
  Norway: "Europe",
  Denmark: "Europe",
  Finland: "Europe",
  Iceland: "Europe",
  Switzerland: "Europe",
  Greece: "Europe",
  Japan: "Asia",
  China: "Asia",
  Vietnam: "Asia",
  Thailand: "Asia",
  Indonesia: "Asia",
  Bangladesh: "Asia",
  Laos: "Asia",
  Turkey: "Asia",
  Nigeria: "Africa",
  Botswana: "Africa",
  Mali: "Africa",
  Mauritius: "Africa",
  Gabon: "Africa",
  "United States": "Americas",
  Colombia: "Americas",
  Chile: "Americas",
  Peru: "Americas",
  Palau: "Oceania",
};

/** What tells a flag from its look-alike, for the flags that have one. */
const FLAG_NOTES: Partial<Record<FlagCountry, string>> = {
  Indonesia:
    "Monaco's flag is the same red over white, only squarer; Poland's is white over red.",
  Poland: "Upside down it would be Indonesia's (or Monaco's): red over white.",
  Ireland:
    "Ivory Coast's flag has the same colours in reverse: orange at the hoist.",
  Russia:
    "Slovenia, Slovakia and Serbia use the same colours, each with a coat of arms.",
  Netherlands:
    "Luxembourg's is the same, with a lighter blue and a longer shape.",
  Japan:
    "Bangladesh's disc is red on green, and set towards the hoist; Palau's is yellow on blue.",
  Bangladesh:
    "The disc sits slightly towards the hoist, so it looks centred when the flag flies.",
  Mali: "Guinea's flag has the same colours reversed: red at the hoist.",
  Chile:
    "Texas's state flag is similar, but its blue runs the whole height of the hoist.",
  Finland:
    "The blue cross is the Nordic one, set towards the hoist, like Sweden's and Denmark's.",
};

const flagCard = (country: FlagCountry): QaPayload => {
  const note = FLAG_NOTES[country];
  return qa({
    key: `flag:${country.toLowerCase().replace(/\s+/g, "-")}`,
    question: "Whose flag is this?",
    answer: country === "United States" ? "The United States" : country,
    figure: { ...FLAGS[country], side: "question" },
    ...(note === undefined ? {} : { explanation: note }),
  });
};

const FLAG_COUNTRIES = Object.keys(FLAGS) as FlagCountry[];

export const CAPITALS_DECK: { name: string; document: DeckDocument } = {
  name: "World capitals",
  document: {
    sections: [
      {
        title: "Capitals",
        notes:
          "The capital of each country, by continent; the flag appears with the answer.",
        sections: CONTINENTS.map((continent) => ({
          title: continent,
          cards: CAPITALS.filter((c) => c.continent === continent).map(
            capitalCard,
          ),
        })),
      },
      {
        title: "Flags",
        notes: "Name the country from its flag alone.",
        sections: CONTINENTS.map((continent) => ({
          title: continent,
          cards: FLAG_COUNTRIES.filter(
            (c) => FLAG_CONTINENT[c] === continent,
          ).map(flagCard),
        })).filter((s) => s.cards.length > 0),
      },
    ],
  },
};
