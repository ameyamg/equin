import { describe, expect, it } from "bun:test";
import {
  SPEECH_ENGINES,
  speechEngineDeps,
  SPEECH_PYTHON_DEP_ID,
} from "../core/engines";
import { SPEECH_VOICES, voiceEngine } from "../core/voices";
import { speechModelDeps, speechPythonDep } from ".";

describe("speech engines' dependencies", () => {
  it("every engine's model is a declared model dependency", () => {
    const declared = speechModelDeps.map((d) => d.id);
    for (const engine of SPEECH_ENGINES) {
      expect(declared).toContain(engine.model);
    }
  });

  it("every engine needs the shared Python env, then its model", () => {
    expect(speechPythonDep.id).toBe(SPEECH_PYTHON_DEP_ID);
    for (const engine of SPEECH_ENGINES) {
      expect(speechEngineDeps(engine)).toEqual([
        SPEECH_PYTHON_DEP_ID,
        engine.model,
      ]);
    }
  });
});

describe("speech voices", () => {
  it("every voice's file is one its engine's model dependency downloads", () => {
    for (const voice of SPEECH_VOICES) {
      const engine = voiceEngine(voice);
      const dep = speechModelDeps.find((d) => d.id === engine.model);
      expect(dep?.source.files.map((f) => f.name)).toContain(voice.engineVoice);
    }
  });

  it("voice ids are unique", () => {
    const ids = SPEECH_VOICES.map((v) => v.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
