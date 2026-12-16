import { describe, expect, it } from "vitest";
import type { ToolContext } from "../ports/tools";
import { CalcError, evaluate, formatNumber } from "./calculator";
import { datetimeTool, isTimeZone } from "./datetime";
import { TOOL_IDS } from "./ids";
import { BUILT_IN_TOOLS, createToolRegistry } from "./registry";
import { formatDuration, timerTool } from "./timer";
import { convert, UnitError } from "./units";

const ctx = (over: Partial<ToolContext> = {}): ToolContext => ({
  timeZone: "Europe/London",
  now: () => new Date("2026-12-16T15:04:00Z"),
  signal: new AbortController().signal,
  ...over,
});

describe("calculator (S23)", () => {
  it.each([
    ["1 + 2 * 3", 7],
    ["(1 + 2) * 3", 9],
    ["2 ^ 3 ^ 2", 512],
    ["-2 ^ 2", -4],
    ["2 ^ -1", 0.5],
    ["10 / 4", 2.5],
    ["7 % 3", 1],
    ["50%", 0.5],
    ["200 * 15%", 30],
    ["sqrt(16) + abs(-3)", 7],
    ["round(2.5) + floor(2.9) + ceil(2.1)", 8],
    ["log(1000) + ln(e)", 4],
    ["2 × 3 ÷ 4", 1.5],
    ["1,000 * 3", 3000],
    [".5 + 1.5e2", 150.5],
  ])("%s = %d", (expr, value) => {
    expect(evaluate(expr)).toBeCloseTo(value, 10);
  });

  it("drops float noise in the result", () => {
    expect(formatNumber(evaluate("0.1 + 0.2"))).toBe("0.3");
  });

  it.each([
    ["", "nothing"],
    ["1 / 0", "Division by zero"],
    ["2 +", "ended early"],
    ["(1 + 2", 'Expected ")"'],
    ["alert(1)", 'Unknown name "alert"'],
    ["1; process.exit()", "Unexpected"],
    ["constructor", "Unknown name"],
    ["constructor(1)", "Unknown name"],
    ["toString(1)", "Unknown name"],
    ["10 ^ 400", "finite"],
    ["1".repeat(201), "too long"],
  ])("refuses %j", (expr, message) => {
    expect(() => evaluate(expr)).toThrow(CalcError);
    expect(() => evaluate(expr)).toThrow(message);
  });
});

describe("unit conversion (S23)", () => {
  it.each([
    [5, "km", "mi", 3.10686],
    [1, "mile", "feet", 5280],
    [12, "inches", "cm", 30.48],
    [1, "kg", "lb", 2.20462],
    [16, "oz", "pounds", 1],
    [1, "US gallon", "litres", 3.78541],
    [100, "C", "F", 212],
    [32, "degrees fahrenheit", "celsius", 0],
    [0, "kelvin", "C", -273.15],
    [100, "km/h", "mph", 62.1371],
  ])("%d %s → %s", (v, from, to, expected) => {
    expect(convert(v, from, to)).toBeCloseTo(expected, 3);
  });

  it("refuses unknown units and different kinds", () => {
    expect(() => convert(1, "furlong", "m")).toThrow(UnitError);
    expect(() => convert(1, "kg", "m")).toThrow("Can't convert mass (kg) to length (m)");
    expect(() => convert(1, "C", "m")).toThrow("temperature");
  });
});

describe("date and time (S23)", () => {
  it("uses the user's time zone", async () => {
    const out = await datetimeTool.execute({}, ctx());
    expect(out.content).toBe("Wednesday, 16 December 2026 at 15:04 (Europe/London)");
  });

  it("answers for another zone, and refuses an unknown one", async () => {
    expect((await datetimeTool.execute({ timeZone: "Asia/Tokyo" }, ctx())).content).toContain(
      "Thursday, 17 December 2026 at 00:04",
    );
    expect(() => datetimeTool.execute({ timeZone: "Mars/Olympus" }, ctx())).toThrow("Unknown time zone");
    expect(isTimeZone("America/New_York")).toBe(true);
    expect(isTimeZone("nowhere")).toBe(false);
  });
});

describe("timer (S23)", () => {
  it("runs on the device and tells the model it is set", async () => {
    expect(timerTool.runs).toBe("client");
    const out = await timerTool.execute({ seconds: 300, label: "pasta" }, ctx());
    expect(out.summary).toBe("pasta timer set for 5 min");
    expect(formatDuration(3725)).toBe("1 h 2 min 5 s");
  });
});

describe("tool registry (S23)", () => {
  it("has every built-in, with JSON Schema parameters and no $schema key", () => {
    const specs = createToolRegistry().specs();
    expect(specs.map((s) => s.name)).toEqual([...TOOL_IDS]);
    const calc = specs.find((s) => s.name === "calculate");
    expect(calc?.parameters).toMatchObject({ type: "object", required: ["expression"] });
    expect(JSON.stringify(specs)).not.toContain("$schema");
    expect(Object.keys(BUILT_IN_TOOLS)).toEqual([...TOOL_IDS]);
  });

  it("offers only the allowed tools, and refuses a call to any other", async () => {
    const reg = createToolRegistry(["calculate"]);
    expect(reg.names).toEqual(["calculate"]);
    const out = await reg.run({ id: "c1", name: "set_timer", arguments: '{"seconds":5}' }, ctx());
    expect(out.run.ok).toBe(false);
    expect(out.content).toMatch(/^Error: There is no tool called "set_timer"/);
    expect(createToolRegistry([]).names).toEqual([]);
  });

  it("runs a valid call, with only the validated arguments", async () => {
    const out = await createToolRegistry().run(
      { id: "c1", name: "calculate", arguments: '{"expression":"6*7","extra":"<script>"}' },
      ctx(),
    );
    expect(out).toEqual({
      run: { id: "c1", name: "calculate", runs: "server", ok: true, args: { expression: "6*7" }, summary: "6*7 = 42" },
      content: "42",
    });
  });

  it.each([
    ["not json", "{", "not valid JSON"],
    ["a missing argument", "{}", "Invalid arguments: expression"],
    ["a wrong type", '{"seconds":"soon"}', "Invalid arguments: seconds"],
    ["an out-of-range timer", '{"seconds":999999}', "Invalid arguments: seconds"],
  ])("sends back an error for %s", async (_what, args, message) => {
    const name = args.includes("seconds") ? "set_timer" : "calculate";
    const out = await createToolRegistry().run({ id: "c1", name, arguments: args }, ctx());
    expect(out.run.ok).toBe(false);
    expect(out.content).toContain(message);
  });

  it("sends back a tool's own failure as an error, not a crash", async () => {
    const out = await createToolRegistry().run(
      { id: "c1", name: "calculate", arguments: '{"expression":"1/0"}' },
      ctx(),
    );
    expect(out).toMatchObject({ run: { ok: false, args: { expression: "1/0" } }, content: "Error: Division by zero." });
  });
});
