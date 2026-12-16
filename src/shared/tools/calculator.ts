import { z } from "zod";
import type { Tool } from "../ports/tools";

export const MAX_EXPRESSION = 200;

const FUNCTIONS: Record<string, (x: number) => number> = {
  sqrt: Math.sqrt,
  abs: Math.abs,
  round: Math.round,
  floor: Math.floor,
  ceil: Math.ceil,
  sin: Math.sin,
  cos: Math.cos,
  tan: Math.tan,
  ln: Math.log,
  log: Math.log10,
  exp: Math.exp,
};
const CONSTANTS: Record<string, number> = { pi: Math.PI, e: Math.E };

export class CalcError extends Error {}

/**
 * Evaluates arithmetic with a small recursive-descent parser: numbers, + - * / % ^, parentheses, unary minus,
 * a few functions and constants. Never `eval`: anything else is a CalcError.
 */
export function evaluate(expression: string): number {
  const src = expression.replace(/×/g, "*").replace(/÷/g, "/").replace(/,/g, "").toLowerCase();
  if (src.length > MAX_EXPRESSION) throw new CalcError("That expression is too long.");
  let i = 0;
  const peek = () => {
    while (src[i] === " ") i++;
    return src[i];
  };
  const expect = (ch: string) => {
    if (peek() !== ch) throw new CalcError(`Expected "${ch}" at position ${i + 1}.`);
    i++;
  };

  const primary = (): number => {
    const ch = peek();
    if (ch === "(") {
      i++;
      const v = sum();
      expect(")");
      return v;
    }
    if (ch === "-" || ch === "+") {
      i++;
      const v = power();
      return ch === "-" ? -v : v;
    }
    const num = /^(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/.exec(src.slice(i));
    if (num) {
      i += num[0].length;
      return Number(num[0]);
    }
    const word = /^[a-z]+/.exec(src.slice(i));
    if (word) {
      i += word[0].length;
      // Own properties only: "constructor" or "__proto__" must never reach Object.prototype.
      if (Object.hasOwn(CONSTANTS, word[0])) return CONSTANTS[word[0]];
      const fn = Object.hasOwn(FUNCTIONS, word[0]) ? FUNCTIONS[word[0]] : undefined;
      if (!fn) throw new CalcError(`Unknown name "${word[0]}".`);
      expect("(");
      const v = sum();
      expect(")");
      return fn(v);
    }
    throw new CalcError(ch === undefined ? "The expression ended early." : `Unexpected "${ch}" at position ${i + 1}.`);
  };

  const postfix = (): number => {
    let v = primary();
    while (peek() === "%" && !/^\s*[\d(.]/.test(src.slice(i + 1))) {
      // "50%" alone means 0.5; "7 % 3" is the remainder (handled in product)
      i++;
      v /= 100;
    }
    return v;
  };

  const power = (): number => {
    const base = postfix();
    if (peek() === "^") {
      i++;
      return base ** power(); // right-associative
    }
    return base;
  };

  const product = (): number => {
    let v = power();
    for (let op = peek(); op === "*" || op === "/" || op === "%"; op = peek()) {
      i++;
      const r = power();
      if ((op === "/" || op === "%") && r === 0) throw new CalcError("Division by zero.");
      v = op === "*" ? v * r : op === "/" ? v / r : v % r;
    }
    return v;
  };

  const sum = (): number => {
    let v = product();
    for (let op = peek(); op === "+" || op === "-"; op = peek()) {
      i++;
      const r = product();
      v = op === "+" ? v + r : v - r;
    }
    return v;
  };

  if (!src.trim()) throw new CalcError("There is nothing to calculate.");
  const value = sum();
  if (peek() !== undefined) throw new CalcError(`Unexpected "${peek()}" at position ${i + 1}.`);
  if (!Number.isFinite(value)) throw new CalcError("The result is not a finite number.");
  return value;
}

/** Up to 12 significant digits, without float noise such as 0.30000000000000004. */
export const formatNumber = (n: number) => String(Number.parseFloat(n.toPrecision(12)));

export const calculatorTool: Tool<z.ZodObject<{ expression: z.ZodString }>> = {
  name: "calculate",
  label: "Calculator",
  description:
    "Evaluate an arithmetic expression exactly. Supports + - * / % ^, parentheses, sqrt, abs, round, floor, ceil, sin, cos, tan (radians), ln, log (base 10), exp, pi and e. Use it for any arithmetic instead of working it out yourself.",
  schema: z.object({
    expression: z.string().min(1).max(MAX_EXPRESSION).describe("The expression, for example (12.5 * 4) / 3"),
  }),
  runs: "server",
  execute({ expression }) {
    const result = formatNumber(evaluate(expression));
    return { content: result, summary: `${expression.trim()} = ${result}` };
  },
};
