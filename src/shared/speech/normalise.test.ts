import { describe, expect, it } from "vitest";
import { normaliseForSpeech, readInlineCode, readMaths } from "./normalise";

describe("normaliseForSpeech (S41)", () => {
  it.each([
    // versions
    ["Update to v2.1 today.", "Update to version 2.1 today."],
    ["Node 24.14.0 is out.", "Node 24 point 14 point 0 is out."],
    ["Install v3 first.", "Install version 3 first."],
    // units
    ["It needs 5 GB of space.", "It needs 5 gigabytes of space."],
    ["A 1GB file.", "A 1 gigabyte file."],
    ["Replies in 10 ms.", "Replies in 10 milliseconds."],
    ["A 3.5 GHz chip.", "A 3.5 gigahertz chip."],
    ["About 250 MB.", "About 250 megabytes."],
    ["It weighs 2 kg and is 30 cm long.", "It weighs 2 kilograms and is 30 centimetres long."],
    ["Drive at 60 mph or 100 km/h.", "Drive at 60 miles per hour or 100 kilometres per hour."],
    ["It's 21°C outside.", "It's 21 degrees Celsius outside."],
    ["Wait 5 mins.", "Wait 5 minutes."],
    ["Runs at 60 fps.", "Runs at 60 frames per second."],
    // percentages and ranges
    ["Prices rose 5%.", "Prices rose 5 percent."],
    ["Expect 5-10% more.", "Expect 5 to 10 percent more."],
    ["Pages 10–20 cover it.", "Pages 10 to 20 cover it."],
    ["From 2020-2024.", "From 2020 to 2024."],
    ["It costs $5-$10.", "It costs $5 to $10."],
    ["On 2024-01-15 it shipped.", "On 2024-01-15 it shipped."],
    ["COVID-19 and GPT-4 stay.", "COVID-19 and GPT-4 stay."],
    ["Call 555-0123 now.", "Call 555-0123 now."],
    // abbreviations
    ["Fruit, e.g. apples.", "Fruit, for example apples."],
    ["The cache, i.e. memory.", "The cache, that is memory."],
    ["Apples, pears, etc. Then more.", "Apples, pears, and so on. Then more."],
    ["Apples, pears, etc., all fine.", "Apples, pears, and so on, all fine."],
    ["React vs. Vue.", "React versus Vue."],
    ["Tea w/ milk, w/o sugar.", "Tea with milk, without sugar."],
    ["It's approx. 3 hours.", "It's approximately 3 hours."],
    ["Item #3 wins.", "Item number 3 wins."],
    // arrows and symbols
    ["Settings → Voice.", "Settings to Voice."],
    ["Input -> output.", "Input to output."],
    ["Salt & pepper.", "Salt and pepper."],
    ["It's ~20 minutes.", "It's about 20 minutes."],
    ["A 1920x1080 screen.", "A 1920 by 1080 screen."],
    ["2 + 2 = 4.", "2 plus 2 equals 4."],
    ["The mask is 0x1F.", "The mask is 0x1F."],
    ["Score ≥ 90.", "Score at least 90."],
    // paths and identifiers
    ["Open src/shared/speech/speakable.ts now.", "Open speakable dot ts now."],
    ["Edit package.json first.", "Edit package dot json first."],
    ["Learn Node.js and Vue.js.", "Learn Node JS and Vue JS."],
    ["Set BETTER_AUTH_SECRET first.", "Set better auth secret first."],
    ["Pass max_tokens too.", "Pass max tokens too."],
    ["Call getUserProfileById.", "Call get user profile by id."],
    ["Use useState and TypeScript.", "Use useState and TypeScript."],
    // emoji
    ["Done! 🎉", "Done!"],
    ["Great work 👍🏽 team ❤️.", "Great work team."],
  ])("%s", (input, spoken) => {
    expect(normaliseForSpeech(input)).toBe(spoken);
  });

  it("leaves plain prose alone", () => {
    expect(normaliseForSpeech("Canberra is the capital of Australia.")).toBe("Canberra is the capital of Australia.");
  });
});

describe("readInlineCode (S41)", () => {
  it.each([
    ["useState", "useState"],
    ["render()", "render"],
    ["git status", "git status"],
    ["package.json", "package dot json"],
    ["max_tokens", "max tokens"],
    ["const x = items.map((i) => i * 2)", "the code on screen"],
    ["SELECT * FROM orders ORDER BY created_at DESC LIMIT 10", "the code on screen"],
    ["a-really-long-identifier-name-that-goes-on", "the code on screen"],
    ["averyveryverylongidentifiernamethatgoeson", "the code on screen"],
  ])("%s", (code, spoken) => {
    expect(readInlineCode(code)).toBe(spoken);
  });
});

describe("readMaths (S41)", () => {
  it.each([
    ["E = mc^2", "E equals m c squared"],
    ["\\pi r^2", "pi r squared"],
    ["a^2 + b^2 = c^2", "a squared plus b squared equals c squared"],
    ["\\frac{1}{2}", "1 over 2"],
    ["\\sqrt{x}", "the square root of x"],
    ["x^{n}", "x to the power of n"],
    ["x \\geq 0", "x is at least 0"],
    ["\\int_0^1 f(x)\\,dx", "a formula"],
    ["\\begin{pmatrix} a & b \\end{pmatrix}", "a formula"],
  ])("%s", (tex, spoken) => {
    expect(readMaths(tex)).toBe(spoken);
  });
});
