import { describe, expect, it } from "vitest";
import { isHighQualityVoice, preferredVoice, rankVoices } from "./voice-quality";

const v = (name: string, lang = "en-US") => ({ id: name, name, lang });

describe("browser voice quality (S43)", () => {
  it("knows the names browsers give their better voices", () => {
    for (const name of [
      "Microsoft Aria Online (Natural) - English (United States)",
      "Samantha (Enhanced)",
      "Ava (Premium)",
      "Google UK English Female Neural",
    ])
      expect(isHighQualityVoice(name), name).toBe(true);
    for (const name of [
      "Microsoft David - English (United States)",
      "Google US English",
      "Naturalist",
      "Supernatural Fred",
      "Fred",
    ])
      expect(isHighQualityVoice(name), name).toBe(false);
  });

  it("lists the better voices first, then by language and name", () => {
    const voices = [v("Fred"), v("Zira", "en-GB"), v("Aria (Natural)", "en-US"), v("Amélie (Enhanced)", "fr-FR")];
    expect(rankVoices(voices).map((x) => x.name)).toEqual(["Aria (Natural)", "Amélie (Enhanced)", "Zira", "Fred"]);
  });

  it("prefers a better voice in the reply's language, else none so the browser decides", () => {
    const voices = [
      v("Fred"),
      v("Amélie (Enhanced)", "fr-FR"),
      v("Aria (Natural)", "en-US"),
      v("Libby (Natural)", "en-GB"),
    ];
    expect(preferredVoice(voices, "en-GB")?.name).toBe("Libby (Natural)");
    expect(preferredVoice(voices, "en-US")?.name).toBe("Aria (Natural)");
    expect(preferredVoice(voices, undefined)).toBeUndefined();
    expect(preferredVoice(voices, "en")?.lang).toMatch(/^en-/);
    expect(preferredVoice(voices, "fr-CA")?.name).toBe("Amélie (Enhanced)");
    expect(preferredVoice(voices, "de-DE")).toBeUndefined();
    expect(preferredVoice([v("Fred")], "en-US")).toBeUndefined();
  });
});
