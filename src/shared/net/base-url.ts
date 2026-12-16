// SSRF guard for base URLs the Worker will call on a user's behalf (ADR-0005, RISK-04). Pure: no DNS.
// A hostname that resolves to a private address is a documented known gap (Workers egress cannot reach
// private networks); literal private addresses, local names and non-https schemes are rejected here.

export type BaseUrlCheck = { ok: true; url: string } | { ok: false; reason: string };

const LOCAL_SUFFIXES = [".localhost", ".local", ".internal", ".lan", ".home.arpa", ".intranet", ".corp"];

function ipv4ToInt(host: string): number | null {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((p) => /^\d{1,3}$/.test(p))) return null;
  const nums = parts.map(Number);
  if (nums.some((n) => n > 255)) return null;
  return ((nums[0] << 24) >>> 0) + (nums[1] << 16) + (nums[2] << 8) + nums[3];
}

const cidr = (base: string, bits: number) => {
  const start = ipv4ToInt(base) as number;
  const size = 2 ** (32 - bits);
  return (n: number) => n >= start && n < start + size;
};

/** Non-public IPv4 ranges (RFC 6890 and friends), including cloud metadata at 169.254.169.254. */
const PRIVATE_V4 = [
  cidr("0.0.0.0", 8),
  cidr("10.0.0.0", 8),
  cidr("100.64.0.0", 10),
  cidr("127.0.0.0", 8),
  cidr("169.254.0.0", 16),
  cidr("172.16.0.0", 12),
  cidr("192.0.0.0", 24),
  cidr("192.0.2.0", 24),
  cidr("192.168.0.0", 16),
  cidr("198.18.0.0", 15),
  cidr("198.51.100.0", 24),
  cidr("203.0.113.0", 24),
  cidr("224.0.0.0", 4),
  cidr("240.0.0.0", 4),
];

const ALWAYS_BLOCKED_V4 = [cidr("169.254.0.0", 16), cidr("0.0.0.0", 8)];

export const isPrivateIpv4 = (host: string) => {
  const n = ipv4ToInt(host);
  return n !== null && PRIVATE_V4.some((inRange) => inRange(n));
};

/** IPv6 literals are allowed only in global unicast space (2000::/3), excluding documentation. */
function isBlockedIpv6(bracketed: string): boolean {
  const host = bracketed.slice(1, -1).toLowerCase();
  const first = host.split(":")[0];
  if (!first) return true; // ::, ::1, ::ffff:… (IPv4-mapped) and other compressed-leading forms
  const hextet = Number.parseInt(first, 16);
  if (Number.isNaN(hextet) || hextet < 0x2000 || hextet > 0x3fff) return true;
  return host.startsWith("2001:db8:") || host.startsWith("2001:0db8:");
}

const PRIVATE_REASON =
  "Private, local and internal addresses cannot be reached from the server. Use a public or tunnel URL.";

/** Why the server must not call this URL's host, or null when it may. Shared by base URLs and fetched pages. */
function blockedHost(url: URL, allowPrivate: boolean): string | null {
  const host = url.hostname.toLowerCase().replace(/\.$/, "");
  // Never allowed, even in local development: link-local (cloud metadata at 169.254.169.254) and "any".
  if (
    ALWAYS_BLOCKED_V4.some((inRange) => inRange(ipv4ToInt(host) ?? -1)) ||
    /^\[(fe[89ab][0-9a-f]?:|::\])/.test(host)
  ) {
    return "Link-local and metadata addresses can never be used.";
  }
  if (allowPrivate) return null;
  const blocked =
    host === "localhost" ||
    LOCAL_SUFFIXES.some((s) => host.endsWith(s)) ||
    (host.startsWith("[") ? isBlockedIpv6(host) : isPrivateIpv4(host)) ||
    (!host.startsWith("[") && !host.includes("."));
  return blocked ? PRIVATE_REASON : null;
}

/** Validates and normalises a base URL for server-side calls. `allowPrivate` is for local development only. */
export function checkServerBaseUrl(raw: string, opts: { allowPrivate?: boolean } = {}): BaseUrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "Enter a full URL, like https://api.example.com/v1" };
  }
  if (url.username || url.password) return { ok: false, reason: "Put credentials in the key or headers, not the URL" };
  if (url.search || url.hash) return { ok: false, reason: "The base URL cannot have a query string or fragment" };
  const allowPrivate = opts.allowPrivate === true;
  const linkLocal = blockedHost(url, true);
  if (linkLocal) return { ok: false, reason: linkLocal };
  if (url.protocol !== "https:" && !(allowPrivate && url.protocol === "http:")) {
    return { ok: false, reason: "The base URL must use https://" };
  }
  const reason = blockedHost(url, allowPrivate);
  if (reason) return { ok: false, reason };
  return { ok: true, url: `${url.origin}${url.pathname.replace(/\/+$/, "")}` };
}

/**
 * A web page the server will fetch for the web fetch tool (S25), checked again on every redirect. http and https
 * on public hosts only; a query string is fine, the fragment is dropped, credentials and odd ports are refused.
 */
export function checkFetchUrl(raw: string, opts: { allowPrivate?: boolean } = {}): BaseUrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "That isn't a full web address, like https://example.com/page" };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return { ok: false, reason: "Only http:// and https:// pages can be read." };
  }
  if (url.username || url.password)
    return { ok: false, reason: "Addresses with a user name or password can't be read." };
  const allowPrivate = opts.allowPrivate === true;
  if (!allowPrivate && url.port && url.port !== "80" && url.port !== "443") {
    return { ok: false, reason: "Only the standard web ports (80 and 443) can be read." };
  }
  const reason = blockedHost(url, allowPrivate);
  if (reason) return { ok: false, reason };
  url.hash = "";
  return { ok: true, url: url.toString() };
}

/**
 * Browser-direct connections (S12): the browser, not the Worker, calls this URL, so private hosts such
 * as localhost are the point. Only http(s) and no embedded credentials. The server never fetches it.
 */
export function checkBrowserBaseUrl(raw: string): BaseUrlCheck {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return { ok: false, reason: "Enter a full URL, like http://localhost:11434/v1" };
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, reason: "Use an http:// or https:// address" };
  }
  if (url.username || url.password) return { ok: false, reason: "Leave the user name and password out of the URL" };
  url.hash = "";
  url.search = "";
  return { ok: true, url: url.toString().replace(/\/+$/, "") };
}
