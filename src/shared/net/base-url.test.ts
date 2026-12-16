import { describe, expect, it } from "vitest";
import { checkServerBaseUrl, isPrivateIpv4 } from "./base-url";

const ok = (u: string, opts?: { allowPrivate?: boolean }) => checkServerBaseUrl(u, opts).ok;

describe("SSRF guard for server-side base URLs (S07)", () => {
  it("accepts public https URLs and normalises the trailing slash", () => {
    expect(checkServerBaseUrl("https://api.openai.com/v1/")).toEqual({ ok: true, url: "https://api.openai.com/v1" });
    expect(ok("https://ollama.example.com")).toBe(true);
    expect(ok("https://8.8.8.8/v1")).toBe(true);
    expect(ok("https://[2606:4700::1111]/v1")).toBe(true);
  });

  it("requires https", () => {
    expect(ok("http://api.example.com/v1")).toBe(false);
    expect(ok("ftp://api.example.com")).toBe(false);
    expect(ok("file:///etc/passwd")).toBe(false);
    expect(ok("not a url")).toBe(false);
  });

  it.each([
    "https://localhost:11434/v1",
    "https://LOCALHOST/v1",
    "https://ollama.localhost/v1",
    "https://printer.local",
    "https://db.internal",
    "https://router",
    "https://127.0.0.1/v1",
    "https://127.1/v1",
    "https://2130706433/v1",
    "https://0x7f000001/v1",
    "https://10.0.0.5",
    "https://172.16.3.4",
    "https://192.168.1.10:11434/v1",
    "https://169.254.169.254/latest/meta-data",
    "https://100.64.0.1",
    "https://0.0.0.0",
    "https://[::1]/v1",
    "https://[::]/v1",
    "https://[::ffff:127.0.0.1]/v1",
    "https://[fe80::1]/v1",
    "https://[fc00::1]/v1",
    "https://[fd12:3456::1]/v1",
    "https://localhost./v1",
  ])("rejects the private or local address %s", (u) => {
    expect(ok(u)).toBe(false);
  });

  it("rejects credentials, query strings and fragments", () => {
    expect(ok("https://user:pass@api.example.com")).toBe(false);
    expect(ok("https://api.example.com/v1?x=1")).toBe(false);
    expect(ok("https://api.example.com/v1#x")).toBe(false);
  });

  it("allows http and local hosts only when explicitly allowed (local development)", () => {
    expect(ok("http://localhost:11434/v1", { allowPrivate: true })).toBe(true);
    expect(ok("http://192.168.1.10:11434/v1", { allowPrivate: true })).toBe(true);
    expect(ok("ftp://localhost", { allowPrivate: true })).toBe(false);
  });

  it("never allows link-local or metadata addresses, even in local development", () => {
    for (const u of [
      "http://169.254.169.254/latest",
      "https://169.254.1.1",
      "http://0.0.0.0:11434",
      "http://[fe80::1]/",
      "http://[::]/",
    ]) {
      expect(ok(u, { allowPrivate: true })).toBe(false);
    }
  });

  it("classifies IPv4 ranges", () => {
    expect(isPrivateIpv4("172.31.255.255")).toBe(true);
    expect(isPrivateIpv4("172.32.0.0")).toBe(false);
    expect(isPrivateIpv4("1.1.1.1")).toBe(false);
    expect(isPrivateIpv4("not.an.ip.addr")).toBe(false);
  });
});
