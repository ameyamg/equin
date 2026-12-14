import type {
  DeckDocument,
  DeckFields,
} from "@plugins/apps/plugins/flashcards/plugins/decks/core";
import type { QaCard } from "@plugins/apps/plugins/flashcards/plugins/qa/core";

// Demo's Flashcards, as data: "Portuguese for Lisbon" is the European
// Portuguese (never Brazilian) Demo is learning for the spring trip to Lisbon
// — greetings, the café, getting around, numbers and time, shopping and
// eating out — a question & answer deck, each card the English asked, the
// Portuguese recalled, and a pronunciation hint with a usage note. "World
// flags" is a geography deck of its own fields: each country's real flag
// (flag-icons' drawing, vendored with its MIT licence in
// `data/flashcards/flags/`), its name and its capital, one section per
// continent.

/** One card, checked against the question & answer deck's card type. */
const qa = (card: QaCard): QaCard => card;

// ---------------------------------------------------------------------------
// Portuguese for Lisbon
// ---------------------------------------------------------------------------

const GREETINGS: QaCard[] = [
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

const CAFE: QaCard[] = [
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

const GETTING_AROUND: QaCard[] = [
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

const NUMBERS_AND_TIME: QaCard[] = [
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

const SHOPPING_AND_EATING_OUT: QaCard[] = [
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
// World flags
// ---------------------------------------------------------------------------

/** World flags' field ids: its faces' ids and its cards' payload keys. */
export const WORLD_FLAGS_FIELDS = {
  flag: "flag",
  country: "country",
  capital: "capital",
  note: "note",
} as const;

/**
 * World flags' fields: a country's flag (its real SVG, drawn as an image in
 * its own colours), its name and its capital — three faces, so the deck
 * has a Show / Recall picker — and a note folded behind Explain (a capital
 * that is a common trap, a look-alike flag). Shown the flag, recall the
 * country and its capital. A card is the same card by its country.
 */
export const WORLD_FLAGS_DECK: DeckFields = {
  fields: [
    {
      id: WORLD_FLAGS_FIELDS.flag,
      label: "Flag",
      type: "image",
      role: "face",
      required: true,
    },
    {
      id: WORLD_FLAGS_FIELDS.country,
      label: "Country",
      type: "text",
      role: "face",
      required: true,
      options: { look: "prompt" },
    },
    {
      id: WORLD_FLAGS_FIELDS.capital,
      label: "Capital",
      type: "text",
      role: "face",
      required: true,
      options: { look: "prompt" },
    },
    {
      id: WORLD_FLAGS_FIELDS.note,
      label: "Note",
      type: "text",
      role: "extra",
      fold: "Explain",
    },
  ],
  identity: [WORLD_FLAGS_FIELDS.country],
  summary: [WORLD_FLAGS_FIELDS.country, WORLD_FLAGS_FIELDS.capital],
  chip: [WORLD_FLAGS_FIELDS.country],
  defaultDirection: {
    show: [WORLD_FLAGS_FIELDS.flag],
    recall: [WORLD_FLAGS_FIELDS.country, WORLD_FLAGS_FIELDS.capital],
  },
};

/** A World flags card's payload. */
export interface WorldFlagCard {
  flag: { svg: string; alt: string };
  country: string;
  capital: string;
  note?: string;
}

/** World flags' sections, in order: one per continent. */
export const CONTINENTS = [
  "Europe",
  "Asia",
  "Africa",
  "Americas",
  "Oceania",
] as const;
type Continent = (typeof CONTINENTS)[number];

/**
 * A country: its ISO 3166-1 alpha-2 code (its flag is
 * `data/flashcards/flags/<code>.svg`, flag-icons' 4×3 drawing), what the
 * flag shows in words (the image's alt), and a note when the capital is a
 * common trap or the flag has a look-alike.
 */
interface Country {
  continent: Continent;
  code: string;
  country: string;
  capital: string;
  flag: string;
  note?: string;
}

const COUNTRIES: readonly Country[] = [
  // Europe
  {
    continent: "Europe",
    code: "pt",
    country: "Portugal",
    capital: "Lisbon",
    flag: "green at the hoist, red beyond, the national arms on the line between",
  },
  {
    continent: "Europe",
    code: "es",
    country: "Spain",
    capital: "Madrid",
    flag: "red, a double-width yellow and red stripes, the coat of arms towards the hoist",
  },
  {
    continent: "Europe",
    code: "gb",
    country: "United Kingdom",
    capital: "London",
    flag: "the Union Jack: red and white crosses over a white-edged red saltire on blue",
  },
  {
    continent: "Europe",
    code: "fr",
    country: "France",
    capital: "Paris",
    flag: "vertical blue, white and red stripes",
  },
  {
    continent: "Europe",
    code: "it",
    country: "Italy",
    capital: "Rome",
    flag: "vertical green, white and red stripes",
  },
  {
    continent: "Europe",
    code: "de",
    country: "Germany",
    capital: "Berlin",
    flag: "horizontal black, red and gold stripes",
  },
  {
    continent: "Europe",
    code: "ie",
    country: "Ireland",
    capital: "Dublin",
    flag: "vertical green, white and orange stripes",
    note: "Ivory Coast's flag has the same colours in reverse: orange at the hoist.",
  },
  {
    continent: "Europe",
    code: "be",
    country: "Belgium",
    capital: "Brussels",
    flag: "vertical black, yellow and red stripes",
  },
  {
    continent: "Europe",
    code: "nl",
    country: "Netherlands",
    capital: "Amsterdam",
    flag: "horizontal red, white and blue stripes",
    note: "Amsterdam is the capital by the constitution; the government and parliament sit in The Hague. Luxembourg's flag is the same, with a lighter blue and a longer shape.",
  },
  {
    continent: "Europe",
    code: "at",
    country: "Austria",
    capital: "Vienna",
    flag: "horizontal red, white and red stripes",
  },
  {
    continent: "Europe",
    code: "pl",
    country: "Poland",
    capital: "Warsaw",
    flag: "white over red",
    note: "Upside down it would be Indonesia's (or Monaco's): red over white.",
  },
  {
    continent: "Europe",
    code: "ua",
    country: "Ukraine",
    capital: "Kyiv",
    flag: "blue over yellow",
  },
  {
    continent: "Europe",
    code: "ru",
    country: "Russia",
    capital: "Moscow",
    flag: "horizontal white, blue and red stripes",
    note: "Slovenia, Slovakia and Serbia use the same colours, each with a coat of arms.",
  },
  {
    continent: "Europe",
    code: "hu",
    country: "Hungary",
    capital: "Budapest",
    flag: "horizontal red, white and green stripes",
  },
  {
    continent: "Europe",
    code: "ee",
    country: "Estonia",
    capital: "Tallinn",
    flag: "horizontal blue, black and white stripes",
  },
  {
    continent: "Europe",
    code: "lt",
    country: "Lithuania",
    capital: "Vilnius",
    flag: "horizontal yellow, green and red stripes",
  },
  {
    continent: "Europe",
    code: "se",
    country: "Sweden",
    capital: "Stockholm",
    flag: "a yellow Nordic cross on blue",
  },
  {
    continent: "Europe",
    code: "no",
    country: "Norway",
    capital: "Oslo",
    flag: "a blue Nordic cross edged in white on red",
  },
  {
    continent: "Europe",
    code: "dk",
    country: "Denmark",
    capital: "Copenhagen",
    flag: "a white Nordic cross on red",
  },
  {
    continent: "Europe",
    code: "fi",
    country: "Finland",
    capital: "Helsinki",
    flag: "a blue Nordic cross on white",
    note: "The blue cross is the Nordic one, set towards the hoist, like Sweden's and Denmark's.",
  },
  {
    continent: "Europe",
    code: "is",
    country: "Iceland",
    capital: "Reykjavík",
    flag: "a red Nordic cross edged in white on blue",
  },
  {
    continent: "Europe",
    code: "ch",
    country: "Switzerland",
    capital: "Bern",
    flag: "a white cross on red",
    note: "Not Zurich or Geneva: Bern is the federal city, where the government sits.",
  },
  {
    continent: "Europe",
    code: "gr",
    country: "Greece",
    capital: "Athens",
    flag: "nine blue and white stripes, a white cross on a blue square in the corner",
  },
  // Asia
  {
    continent: "Asia",
    code: "jp",
    country: "Japan",
    capital: "Tokyo",
    flag: "a red disc on white",
    note: "Bangladesh's disc is red on green, and set towards the hoist; Palau's is yellow on blue.",
  },
  {
    continent: "Asia",
    code: "cn",
    country: "China",
    capital: "Beijing",
    flag: "one large and four small yellow stars on red",
  },
  {
    continent: "Asia",
    code: "kr",
    country: "South Korea",
    capital: "Seoul",
    flag: "a red and blue taegeuk circled by four black trigrams on white",
  },
  {
    continent: "Asia",
    code: "in",
    country: "India",
    capital: "New Delhi",
    flag: "horizontal saffron, white and green stripes, a navy-blue wheel in the middle",
  },
  {
    continent: "Asia",
    code: "th",
    country: "Thailand",
    capital: "Bangkok",
    flag: "red, white, a double-width blue, white and red stripes",
  },
  {
    continent: "Asia",
    code: "vn",
    country: "Vietnam",
    capital: "Hanoi",
    flag: "a yellow star on red",
    note: "Not Ho Chi Minh City (Saigon), the largest city: Hanoi, in the north.",
  },
  {
    continent: "Asia",
    code: "la",
    country: "Laos",
    capital: "Vientiane",
    flag: "a white disc on a blue band between two red stripes",
  },
  {
    continent: "Asia",
    code: "id",
    country: "Indonesia",
    capital: "Jakarta",
    flag: "red over white",
    note: "A new capital, Nusantara on Borneo, is being built, but Jakarta remains the capital for now. Monaco's flag is the same red over white, only squarer; Poland's is white over red.",
  },
  {
    continent: "Asia",
    code: "bd",
    country: "Bangladesh",
    capital: "Dhaka",
    flag: "a red disc, set towards the hoist, on green",
    note: "The disc sits slightly towards the hoist, so it looks centred when the flag flies.",
  },
  {
    continent: "Asia",
    code: "tr",
    country: "Turkey",
    capital: "Ankara",
    flag: "a white crescent and star on red",
    note: "Not Istanbul, the largest city: Ankara has been the capital since 1923.",
  },
  // Africa
  {
    continent: "Africa",
    code: "eg",
    country: "Egypt",
    capital: "Cairo",
    flag: "horizontal red, white and black stripes, a golden eagle in the middle",
  },
  {
    continent: "Africa",
    code: "ma",
    country: "Morocco",
    capital: "Rabat",
    flag: "a green five-pointed star outline on red",
    note: "Not Casablanca or Marrakesh: Rabat, on the Atlantic coast.",
  },
  {
    continent: "Africa",
    code: "ke",
    country: "Kenya",
    capital: "Nairobi",
    flag: "black, red and green stripes edged in white, a Maasai shield and spears in the middle",
  },
  {
    continent: "Africa",
    code: "ng",
    country: "Nigeria",
    capital: "Abuja",
    flag: "vertical green, white and green stripes",
    note: "Not Lagos, the largest city: Abuja has been the capital since 1991.",
  },
  {
    continent: "Africa",
    code: "za",
    country: "South Africa",
    capital: "Pretoria",
    flag: "a green Y edged in white and gold, a black triangle at the hoist, red above and blue below",
    note: "South Africa has three: Pretoria (government), Cape Town (parliament) and Bloemfontein (courts).",
  },
  {
    continent: "Africa",
    code: "et",
    country: "Ethiopia",
    capital: "Addis Ababa",
    flag: "horizontal green, yellow and red stripes, a yellow star on a blue disc",
  },
  {
    continent: "Africa",
    code: "bw",
    country: "Botswana",
    capital: "Gaborone",
    flag: "light blue with a black stripe edged in white across the middle",
  },
  {
    continent: "Africa",
    code: "ml",
    country: "Mali",
    capital: "Bamako",
    flag: "vertical green, yellow and red stripes",
    note: "Guinea's flag has the same colours reversed: red at the hoist.",
  },
  {
    continent: "Africa",
    code: "mu",
    country: "Mauritius",
    capital: "Port Louis",
    flag: "horizontal red, blue, yellow and green stripes",
  },
  {
    continent: "Africa",
    code: "ga",
    country: "Gabon",
    capital: "Libreville",
    flag: "horizontal green, yellow and blue stripes",
  },
  // Americas
  {
    continent: "Americas",
    code: "us",
    country: "United States",
    capital: "Washington, D.C.",
    flag: "thirteen red and white stripes, fifty white stars on a blue canton",
  },
  {
    continent: "Americas",
    code: "ca",
    country: "Canada",
    capital: "Ottawa",
    flag: "a red maple leaf on a white square between two red bands",
    note: "Not Toronto or Montreal: Ottawa, in Ontario on the border with Quebec.",
  },
  {
    continent: "Americas",
    code: "mx",
    country: "Mexico",
    capital: "Mexico City",
    flag: "vertical green, white and red stripes, an eagle on a cactus in the middle",
  },
  {
    continent: "Americas",
    code: "br",
    country: "Brazil",
    capital: "Brasília",
    flag: "a yellow diamond on green, a starry blue globe in it",
    note: "Not Rio de Janeiro: Brasília, a planned city, has been the capital since 1960.",
  },
  {
    continent: "Americas",
    code: "ar",
    country: "Argentina",
    capital: "Buenos Aires",
    flag: "light blue, white and light blue stripes, a golden sun in the middle",
  },
  {
    continent: "Americas",
    code: "cl",
    country: "Chile",
    capital: "Santiago",
    flag: "white over red, a white star on a blue square in the corner",
    note: "Texas's state flag is similar, but its blue runs the whole height of the hoist.",
  },
  {
    continent: "Americas",
    code: "co",
    country: "Colombia",
    capital: "Bogotá",
    flag: "a wide yellow stripe over blue and red",
  },
  {
    continent: "Americas",
    code: "pe",
    country: "Peru",
    capital: "Lima",
    flag: "vertical red, white and red stripes",
  },
  // Oceania
  {
    continent: "Oceania",
    code: "au",
    country: "Australia",
    capital: "Canberra",
    flag: "blue, the Union Jack in the corner, a large white star below it and the Southern Cross",
    note: "Not Sydney or Melbourne: Canberra was built as a compromise between the two.",
  },
  {
    continent: "Oceania",
    code: "nz",
    country: "New Zealand",
    capital: "Wellington",
    flag: "blue, the Union Jack in the corner, four red stars edged in white",
    note: "Not Auckland, the largest city: Wellington, at the south of the North Island.",
  },
  {
    continent: "Oceania",
    code: "fj",
    country: "Fiji",
    capital: "Suva",
    flag: "light blue, the Union Jack in the corner, the shield of Fiji in the fly",
  },
  {
    continent: "Oceania",
    code: "pw",
    country: "Palau",
    capital: "Ngerulmud",
    flag: "a yellow disc, set towards the hoist, on light blue",
    note: "Not Koror, the largest town: Ngerulmud, on Babeldaob, since 2006.",
  },
];

/** The flag files World flags reads: `flags/<code>.svg` in `data/flashcards/`, one per country. */
export const WORLD_FLAG_FILES: readonly string[] = COUNTRIES.map(
  (c) => `flags/${c.code}.svg`,
);

/**
 * World flags: one card per country — its real flag (from `flagSvg`, the
 * file `flags/<code>.svg` holds), its name, its capital and a note — in one
 * section per continent.
 */
export function worldFlagsDeck(flagSvg: (file: string) => string): {
  name: string;
  document: DeckDocument;
} {
  const card = (c: Country): WorldFlagCard => ({
    flag: {
      svg: flagSvg(`flags/${c.code}.svg`),
      alt: `Flag of ${c.country}: ${c.flag}`,
    },
    country: c.country,
    capital: c.capital,
    ...(c.note === undefined ? {} : { note: c.note }),
  });
  return {
    name: "World flags",
    document: {
      sections: CONTINENTS.map((continent) => ({
        title: continent,
        cards: COUNTRIES.filter((c) => c.continent === continent).map(card),
      })),
    },
  };
}
