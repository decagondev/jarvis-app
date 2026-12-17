// Joining PCM WAV files: Groq's Orpheus voices answer in WAV and take at most 200 characters, so a longer
// text is spoken in pieces and their samples are put back together under one header (S43).

const tag = (b: Uint8Array, at: number) => String.fromCharCode(b[at], b[at + 1], b[at + 2], b[at + 3]);

/** The format chunk and the sample bytes of one WAV. Streamed WAVs may carry unknown (0xFFFFFFFF) sizes, which
 * `subarray` clamps to the bytes there are. */
function parse(bytes: Uint8Array): { fmt: Uint8Array; data: Uint8Array } {
  if (bytes.length < 12 || tag(bytes, 0) !== "RIFF" || tag(bytes, 8) !== "WAVE") throw new Error("Not a WAV file");
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let fmt: Uint8Array | null = null;
  for (let at = 12; at + 8 <= bytes.length; ) {
    const id = tag(bytes, at);
    const size = view.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt ") fmt = bytes.subarray(at, body + size);
    if (id === "data") {
      if (!fmt) break;
      return { fmt, data: bytes.subarray(body, body + size) };
    }
    at = body + size + (size % 2);
  }
  throw new Error("Not a complete WAV file");
}

/** One WAV holding every piece's samples in order. The pieces share a format, as one voice's do. */
export function joinWav(pieces: Uint8Array[]): Uint8Array {
  if (pieces.length === 1) return pieces[0];
  const parsed = pieces.map(parse);
  const fmt = parsed[0].fmt;
  const dataLength = parsed.reduce((n, p) => n + p.data.length, 0);
  const out = new Uint8Array(12 + fmt.length + 8 + dataLength);
  const view = new DataView(out.buffer);
  const write = (at: number, s: string) =>
    out.set(
      [...s].map((c) => c.charCodeAt(0)),
      at,
    );
  write(0, "RIFF");
  view.setUint32(4, out.length - 8, true);
  write(8, "WAVE");
  out.set(fmt, 12);
  const dataAt = 12 + fmt.length;
  write(dataAt, "data");
  view.setUint32(dataAt + 4, dataLength, true);
  let at = dataAt + 8;
  for (const p of parsed) {
    out.set(p.data, at);
    at += p.data.length;
  }
  return out;
}
