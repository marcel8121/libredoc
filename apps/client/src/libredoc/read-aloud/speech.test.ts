import { describe, expect, it } from "vitest";
import { chunksFromText, isLocalVoice, pickVoice, splitSentences } from "./speech";

const v = (name: string, lang: string, localService: boolean, def = false) =>
  ({ name, lang, localService, voiceURI: name, default: def }) as SpeechSynthesisVoice;

describe("read aloud: local voices only (privacy)", () => {
  const voices = [
    v("Google Deutsch", "de-DE", false, true),
    v("Anna", "de-DE", true),
    v("Google US English", "en-US", false),
  ];

  it("detects local voices", () => {
    expect(isLocalVoice(v("a", "de", true))).toBe(true);
    expect(isLocalVoice(v("a", "de", false))).toBe(false);
  });

  it("never picks an online voice, even if it is the default", () => {
    expect(pickVoice("de-DE", null, voices)?.name).toBe("Anna");
    expect(pickVoice(null, null, voices)?.name).toBe("Anna");
  });

  it("returns null if only online voices exist for the language", () => {
    expect(pickVoice("en-US", null, voices)).toBeNull();
    expect(pickVoice("de-DE", null, [voices[0], voices[2]])).toBeNull();
    expect(pickVoice("de-DE", null, [])).toBeNull();
  });

  it("ignores a saved online voice", () => {
    expect(pickVoice("de-DE", "Google Deutsch", voices)?.name).toBe("Anna");
  });

  it("uses the chosen local voice if the language matches", () => {
    const list = [v("Anna", "de-DE", true), v("Hans", "de-AT", true)];
    expect(pickVoice("de-DE", "Hans", list)?.name).toBe("Hans");
    expect(pickVoice("en-US", "Hans", list)).toBeNull();
  });

  it("prefers natural voices and the exact language", () => {
    const list = [v("Anna", "de-DE", true), v("Anna Neural", "de-DE", true), v("Hans", "de-AT", true)];
    expect(pickVoice("de-DE", null, list)?.name).toBe("Anna Neural");
    expect(pickVoice("de-AT", null, list)?.name).toBe("Hans");
  });
});

describe("Text in Saetze zerlegen", () => {
  it("zerlegt an Satzzeichen", () => {
    const c = chunksFromText("Erster Satz. Zweiter Satz! Dritter?");
    expect(c.map((x) => x.text)).toEqual(["Erster Satz.", "Zweiter Satz!", "Dritter?"]);
  });

  it("splits very long sentences and loses no text", () => {
    const text = ("wort ".repeat(120)).trim() + ".";
    const parts = splitSentences(text);
    expect(parts.length).toBeGreaterThan(1);
    expect(parts.every((p) => p.end - p.start <= 221)).toBe(true);
    expect(parts.map((p) => text.slice(p.start, p.end)).join("").replace(/\s/g, "")).toBe(text.replace(/\s/g, ""));
  });

  it("skips chunks without letters or digits", () => {
    expect(chunksFromText("... !!! ?").length).toBe(0);
  });
});
