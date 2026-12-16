import { describe, expect, it } from "vitest";
import { createConnectionSchema, parseHeaderLines, updateConnectionSchema } from "./connections";

const issues = (input: unknown) => {
  const r = createConnectionSchema.safeParse(input);
  return r.success ? [] : r.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`);
};

describe("connection validators (S07)", () => {
  it("requires a key only where the preset needs one", () => {
    expect(issues({ kind: "anthropic", label: "A" })).toEqual(["apiKey: Enter an API key"]);
    expect(issues({ kind: "custom", label: "C", baseUrl: "https://llm.example.com/v1" })).toEqual([]);
    expect(issues({ kind: "ollama", label: "O", baseUrl: "https://ollama.example.com/v1" })).toEqual([]);
  });

  it("requires a base URL for custom and Ollama and refuses one for fixed presets", () => {
    expect(issues({ kind: "custom", label: "C" })).toEqual(["baseUrl: Enter the server's base URL"]);
    expect(issues({ kind: "openai", label: "O", apiKey: "sk-x", baseUrl: "https://evil.example.com" })).toEqual([
      "baseUrl: OpenAI's address cannot be changed",
    ]);
    expect(issues({ kind: "custom", label: "C", baseUrl: "not a url" })[0]).toMatch(/full URL/);
  });

  it("accepts extra headers only for custom, and validates them", () => {
    const base = { kind: "custom", label: "C", baseUrl: "https://llm.example.com/v1" };
    expect(issues({ ...base, headers: { "X-Api-Token": "abc" } })).toEqual([]);
    expect(issues({ ...base, headers: { Host: "x" } })[0]).toMatch(/cannot be set/);
    expect(issues({ ...base, headers: { "Bad Name": "x" } })[0]).toMatch(/letters, digits/);
    expect(issues({ ...base, headers: { "X-A": "a\r\nInjected: 1" } })[0]).toMatch(/line breaks/);
    expect(issues({ kind: "groq", label: "G", apiKey: "gsk", headers: { "X-A": "1" } })[0]).toMatch(/does not take/);
  });

  it("rejects an empty update and a key both replaced and removed", () => {
    expect(updateConnectionSchema.safeParse({}).success).toBe(false);
    expect(updateConnectionSchema.safeParse({ apiKey: "k", clearKey: true }).success).toBe(false);
    expect(updateConnectionSchema.safeParse({ clearKey: true }).success).toBe(true);
  });

  it("parses header lines", () => {
    expect(parseHeaderLines("X-A: 1\n\n  X-B :  two words ")).toEqual({ headers: { "X-A": "1", "X-B": "two words" } });
    expect(parseHeaderLines("nonsense")).toHaveProperty("error");
  });
});
