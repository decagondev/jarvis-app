import { z } from "zod";
import type { Tool } from "../ports/tools";
import { formatNumber } from "./calculator";

type Linear = { kind: string; factor: number; names: string[] };

// Factors to the SI base of each kind (metre, kilogram, litre, metre per second).
const LINEAR: Record<string, Linear> = {
  m: { kind: "length", factor: 1, names: ["m", "meter", "meters", "metre", "metres"] },
  km: { kind: "length", factor: 1000, names: ["km", "kilometer", "kilometers", "kilometre", "kilometres"] },
  cm: { kind: "length", factor: 0.01, names: ["cm", "centimeter", "centimeters", "centimetre", "centimetres"] },
  mm: { kind: "length", factor: 0.001, names: ["mm", "millimeter", "millimeters", "millimetre", "millimetres"] },
  mi: { kind: "length", factor: 1609.344, names: ["mi", "mile", "miles"] },
  yd: { kind: "length", factor: 0.9144, names: ["yd", "yard", "yards"] },
  ft: { kind: "length", factor: 0.3048, names: ["ft", "foot", "feet"] },
  in: { kind: "length", factor: 0.0254, names: ["in", "inch", "inches"] },
  nmi: { kind: "length", factor: 1852, names: ["nmi", "nautical mile", "nautical miles"] },
  kg: { kind: "mass", factor: 1, names: ["kg", "kilogram", "kilograms", "kilo", "kilos"] },
  g: { kind: "mass", factor: 0.001, names: ["g", "gram", "grams"] },
  mg: { kind: "mass", factor: 0.000001, names: ["mg", "milligram", "milligrams"] },
  t: { kind: "mass", factor: 1000, names: ["t", "tonne", "tonnes", "metric ton", "metric tons"] },
  lb: { kind: "mass", factor: 0.45359237, names: ["lb", "lbs", "pound", "pounds"] },
  oz: { kind: "mass", factor: 0.028349523125, names: ["oz", "ounce", "ounces"] },
  st: { kind: "mass", factor: 6.35029318, names: ["st", "stone", "stones"] },
  l: { kind: "volume", factor: 1, names: ["l", "liter", "liters", "litre", "litres"] },
  ml: { kind: "volume", factor: 0.001, names: ["ml", "milliliter", "milliliters", "millilitre", "millilitres"] },
  gal: { kind: "volume", factor: 3.785411784, names: ["gal", "gallon", "gallons", "us gallon", "us gallons"] },
  impgal: {
    kind: "volume",
    factor: 4.54609,
    names: ["imperial gallon", "imperial gallons", "uk gallon", "uk gallons"],
  },
  qt: { kind: "volume", factor: 0.946352946, names: ["qt", "quart", "quarts"] },
  pt: { kind: "volume", factor: 0.473176473, names: ["pt", "pint", "pints", "us pint", "us pints"] },
  cup: { kind: "volume", factor: 0.2365882365, names: ["cup", "cups"] },
  floz: { kind: "volume", factor: 0.0295735295625, names: ["fl oz", "floz", "fluid ounce", "fluid ounces"] },
  tbsp: { kind: "volume", factor: 0.01478676478125, names: ["tbsp", "tablespoon", "tablespoons"] },
  tsp: { kind: "volume", factor: 0.00492892159375, names: ["tsp", "teaspoon", "teaspoons"] },
  mps: { kind: "speed", factor: 1, names: ["m/s", "mps", "meters per second", "metres per second"] },
  kph: { kind: "speed", factor: 1 / 3.6, names: ["km/h", "kph", "kmh", "kilometers per hour", "kilometres per hour"] },
  mph: { kind: "speed", factor: 0.44704, names: ["mph", "miles per hour"] },
  kn: { kind: "speed", factor: 1852 / 3600, names: ["kn", "kt", "knot", "knots"] },
};

const TEMPERATURE: Record<string, { names: string[]; toK: (v: number) => number; fromK: (k: number) => number }> = {
  c: { names: ["c", "°c", "celsius", "centigrade"], toK: (v) => v + 273.15, fromK: (k) => k - 273.15 },
  f: {
    names: ["f", "°f", "fahrenheit"],
    toK: (v) => ((v - 32) * 5) / 9 + 273.15,
    fromK: (k) => ((k - 273.15) * 9) / 5 + 32,
  },
  k: { names: ["k", "kelvin", "kelvins"], toK: (v) => v, fromK: (k) => k },
};

const normal = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/^degrees? /, "");

function find(unit: string) {
  const u = normal(unit);
  for (const [id, t] of Object.entries(TEMPERATURE)) if (t.names.includes(u)) return { id, temperature: t };
  for (const [id, l] of Object.entries(LINEAR)) if (l.names.includes(u)) return { id, linear: l };
  return null;
}

export class UnitError extends Error {}

export function convert(value: number, from: string, to: string): number {
  const a = find(from);
  const b = find(to);
  if (!a) throw new UnitError(`Unknown unit "${from}".`);
  if (!b) throw new UnitError(`Unknown unit "${to}".`);
  if (a.temperature && b.temperature) return b.temperature.fromK(a.temperature.toK(value));
  if (a.linear && b.linear && a.linear.kind === b.linear.kind) return (value * a.linear.factor) / b.linear.factor;
  const kindOf = (x: typeof a) => (x.temperature ? "temperature" : x.linear?.kind);
  throw new UnitError(`Can't convert ${kindOf(a)} (${from}) to ${kindOf(b)} (${to}).`);
}

const unit = z.string().min(1).max(40);

export const unitsTool: Tool<z.ZodObject<{ value: z.ZodNumber; from: z.ZodString; to: z.ZodString }>> = {
  name: "convert_units",
  label: "Unit conversion",
  description:
    "Convert a value between units of length (m, km, cm, mm, mi, yd, ft, in, nmi), mass (kg, g, mg, t, lb, oz, st), volume (l, ml, US gal, imperial gallon, qt, pt, cup, fl oz, tbsp, tsp), temperature (C, F, K) or speed (m/s, km/h, mph, knots).",
  schema: z.object({
    value: z.number().finite().describe("The amount to convert"),
    from: unit.describe("The unit to convert from, for example km or fahrenheit"),
    to: unit.describe("The unit to convert to"),
  }),
  runs: "server",
  execute({ value, from, to }) {
    const result = formatNumber(convert(value, from, to));
    return { content: `${result} ${to}`, summary: `${formatNumber(value)} ${from} = ${result} ${to}` };
  },
};
