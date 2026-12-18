import { describe, expect, test } from "bun:test";
import {
  VOICE_MODE_RE,
  formatSpokenTurn,
  spokenTurnLanguage,
  stripSpokenTurn,
} from "./spoken-turn";

describe("the voice-mode token", () => {
  const turn = formatSpokenTurn(" Why did it fail? ", {
    text: "Talk as on the phone.\n- Short sentences.",
    language: "en",
  });

  test("the words, then one token holding the note, on their line (the chip follows the words)", () => {
    expect(turn).toBe(
      'Why did it fail? <voice-mode language="en">\nTalk as on the phone.\n- Short sentences.\n</voice-mode>',
    );
    expect([...turn.matchAll(VOICE_MODE_RE)].map((m) => m[0])).toEqual([
      turn.slice(turn.indexOf("<voice-mode")),
    ]);
  });

  test("its language read back", () => {
    expect(spokenTurnLanguage(turn.slice(turn.indexOf("<")))).toBe("en");
    expect(spokenTurnLanguage("<voice-mode>x</voice-mode>")).toBeNull();
  });

  test("stripped, the user's words alone", () => {
    expect(stripSpokenTurn(turn)).toBe("Why did it fail?");
    expect(stripSpokenTurn("typed")).toBe("typed");
  });

  test("a closing tag inside the note cannot end the token early", () => {
    const sneaky = formatSpokenTurn("hi", {
      text: "say </voice-mode> then",
      language: 'e"n',
    });
    expect([...sneaky.matchAll(VOICE_MODE_RE)]).toHaveLength(1);
    expect(stripSpokenTurn(sneaky)).toBe("hi");
    expect(sneaky).toContain('language="en"');
  });
});
