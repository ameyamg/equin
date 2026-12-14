-- Custom SQL migration file, put your code below! --
-- migration: 20261211_173857__flashcards_kinds_to_fields --

-- Flashcards: card kinds become per-deck fields
-- (research/2026-12-11-apps-flashcards-generic-card-fields.md). Runs after
-- the expand (the decks' `fields` / `filled_fields` exist, `kind` is still
-- there) and before the contract drops `kind`. Idempotent: it runs twice
-- (boot, then again before the deferred contract), and every statement is
-- guarded by the old shape it converts. Card and face ids are unchanged.

-- 1. Each deck's fields, from its kind (the templates' fields as of this change).
UPDATE flashcards_decks
   SET fields = '{"fields":[{"id":"english","label":"English","type":"text-list","role":"face","required":true},{"id":"sitelen-pona","label":"sitelen pona","type":"sitelen-pona","role":"face","source":"word"},{"id":"sitelen-sitelen","label":"sitelen sitelen","type":"sitelen-sitelen","role":"face","source":"word"},{"id":"word","label":"word","type":"toki-pona-text","role":"face","required":true}],"identity":["word"],"summary":["word","english"],"chip":["sitelen-pona","word"],"defaultDirection":{"show":["sitelen-pona","word"],"recall":["english"]},"ask":{"name":"word","line":"english","glyph":"sitelen-pona","suggestions":"word","lines":{"what":"a Toki Pona word, phrase or sentence (`text`, latin letters, lowercase but proper names) and its English (`gloss`)","type":"toki-pona-text"},"guidance":"The user is learning Toki Pona. Show Toki Pona as lines (never inside a paragraph, except a single word in *italics*), each with its English. Keep to the official ~120 words, and prefer simple words a learner meets first."},"generate":{"by":"toki-pona-sentences","what":"sentences"},"example":"sitelen-pona"}'::jsonb
 WHERE kind = 'toki-pona' AND fields IS NULL;

UPDATE flashcards_decks
   SET fields = '{"fields":[{"id":"key","label":"Key","type":"key","role":"meta"},{"id":"question","label":"Question","type":"text","role":"face","required":true,"options":{"look":"prompt"}},{"id":"answer","label":"Answer","type":"marked","role":"face","required":true},{"id":"figure","label":"Figure","type":"figure","role":"attachment","attachTo":"answer"},{"id":"question-figure","label":"Question figure","type":"figure","role":"attachment","attachTo":"question"},{"id":"explanation","label":"Explanation","type":"text","role":"extra","fold":"Explain"},{"id":"details","label":"Details","type":"text","role":"extra","fold":"Details"},{"id":"related","label":"Related","type":"text-list","role":"extra","fold":"Details"},{"id":"term","label":"Term","type":"text","role":"meta"},{"id":"difficulty","label":"Difficulty","type":"number","role":"meta"},{"id":"tags","label":"Tags","type":"text-list","role":"meta"}],"identity":["key","question"],"summary":["question"],"chip":["question"],"defaultDirection":{"show":["question"],"recall":["answer"]}}'::jsonb
 WHERE kind = 'question-answer' AND fields IS NULL;

-- 2. Toki Pona cards: { toki, meanings } -> { word, english }; the derived
--    sitelen sitelen picture under its field's id.
UPDATE flashcards_cards
   SET payload = (payload - 'toki' - 'meanings')
     || jsonb_strip_nulls(jsonb_build_object('word', payload->'toki', 'english', payload->'meanings'))
 WHERE payload ? 'toki';

UPDATE flashcards_cards
   SET derived = (derived - 'sitelenSitelenSvg')
     || jsonb_build_object('sitelen-sitelen', derived->'sitelenSitelenSvg')
 WHERE derived ? 'sitelenSitelenSvg';

-- 3. Question & answer cards: a figure drawn above the question is the
--    `question-figure` field; `side` is gone from every figure.
UPDATE flashcards_cards
   SET payload = (payload - 'figure')
     || jsonb_build_object('question-figure', (payload->'figure') - 'side')
 WHERE payload->'figure'->>'side' = 'question';

UPDATE flashcards_cards
   SET payload = jsonb_set(payload, '{figure}', (payload->'figure') - 'side')
 WHERE payload->'figure' ? 'side';

-- 4. Deck history versions: `kind` -> `fields`, and their cards' payloads
--    converted as above (a version holds no derived data).
UPDATE entity_versions
   SET snapshot = (snapshot - 'kind') || jsonb_build_object(
     'fields', CASE snapshot->>'kind'
                 WHEN 'toki-pona' THEN '{"fields":[{"id":"english","label":"English","type":"text-list","role":"face","required":true},{"id":"sitelen-pona","label":"sitelen pona","type":"sitelen-pona","role":"face","source":"word"},{"id":"sitelen-sitelen","label":"sitelen sitelen","type":"sitelen-sitelen","role":"face","source":"word"},{"id":"word","label":"word","type":"toki-pona-text","role":"face","required":true}],"identity":["word"],"summary":["word","english"],"chip":["sitelen-pona","word"],"defaultDirection":{"show":["sitelen-pona","word"],"recall":["english"]},"ask":{"name":"word","line":"english","glyph":"sitelen-pona","suggestions":"word","lines":{"what":"a Toki Pona word, phrase or sentence (`text`, latin letters, lowercase but proper names) and its English (`gloss`)","type":"toki-pona-text"},"guidance":"The user is learning Toki Pona. Show Toki Pona as lines (never inside a paragraph, except a single word in *italics*), each with its English. Keep to the official ~120 words, and prefer simple words a learner meets first."},"generate":{"by":"toki-pona-sentences","what":"sentences"},"example":"sitelen-pona"}'::jsonb
                 WHEN 'question-answer' THEN '{"fields":[{"id":"key","label":"Key","type":"key","role":"meta"},{"id":"question","label":"Question","type":"text","role":"face","required":true,"options":{"look":"prompt"}},{"id":"answer","label":"Answer","type":"marked","role":"face","required":true},{"id":"figure","label":"Figure","type":"figure","role":"attachment","attachTo":"answer"},{"id":"question-figure","label":"Question figure","type":"figure","role":"attachment","attachTo":"question"},{"id":"explanation","label":"Explanation","type":"text","role":"extra","fold":"Explain"},{"id":"details","label":"Details","type":"text","role":"extra","fold":"Details"},{"id":"related","label":"Related","type":"text-list","role":"extra","fold":"Details"},{"id":"term","label":"Term","type":"text","role":"meta"},{"id":"difficulty","label":"Difficulty","type":"number","role":"meta"},{"id":"tags","label":"Tags","type":"text-list","role":"meta"}],"identity":["key","question"],"summary":["question"],"chip":["question"],"defaultDirection":{"show":["question"],"recall":["answer"]}}'::jsonb
               END,
     'cards', (SELECT coalesce(jsonb_agg(CASE
                   WHEN c->'payload' ? 'toki' THEN jsonb_set(c, '{payload}',
                     ((c->'payload') - 'toki' - 'meanings')
                       || jsonb_strip_nulls(jsonb_build_object('word', c->'payload'->'toki', 'english', c->'payload'->'meanings')))
                   WHEN c->'payload'->'figure'->>'side' = 'question' THEN jsonb_set(c, '{payload}',
                     ((c->'payload') - 'figure')
                       || jsonb_build_object('question-figure', (c->'payload'->'figure') - 'side'))
                   WHEN c->'payload'->'figure' ? 'side' THEN jsonb_set(c, '{payload,figure}', (c->'payload'->'figure') - 'side')
                   ELSE c
                 END ORDER BY ord), '[]'::jsonb)
                 FROM jsonb_array_elements(snapshot->'cards') WITH ORDINALITY AS e(c, ord)))
 WHERE source_id = 'flashcards-deck'
   AND snapshot->>'kind' IN ('toki-pona', 'question-answer');

-- 5. Each deck's filled fields: the fields at least one of its cards fills,
--    in field order (a render-computed field by its source, a write-computed
--    one by its derived value).
UPDATE flashcards_decks d
   SET filled_fields = coalesce((
     SELECT jsonb_agg(f->>'id' ORDER BY ord)
       FROM jsonb_array_elements(d.fields->'fields') WITH ORDINALITY AS e(f, ord)
      WHERE EXISTS (
        SELECT 1 FROM flashcards_cards c
         WHERE c.deck_id = d.id
           AND CASE f->>'type'
                 WHEN 'sitelen-pona' THEN c.payload ? (f->>'source')
                 WHEN 'sitelen-sitelen' THEN coalesce(c.derived ? (f->>'id'), false)
                 ELSE c.payload ? (f->>'id')
               END)), '[]'::jsonb)
 WHERE d.fields IS NOT NULL;
