// Tiny PCM WAVs for speech tests (S43).

/** A PCM WAV with the given sample bytes; `extra` adds a LIST chunk before the data, as some encoders do. */
export function wav(samples: number[], opts: { extra?: boolean; streamed?: boolean } = {}): Uint8Array {
  const data = new Uint8Array(samples);
  // An odd-sized chunk is followed by a pad byte.
  const list = opts.extra
    ? new Uint8Array([...ascii("LIST"), 4, 0, 0, 0, ...ascii("INFO"), ...ascii("junk"), 3, 0, 0, 0, 7, 7, 7, 0])
    : new Uint8Array();
  const out = new Uint8Array(12 + 24 + list.length + 8 + data.length);
  const view = new DataView(out.buffer);
  out.set(ascii("RIFF"), 0);
  view.setUint32(4, opts.streamed ? 0xffffffff : out.length - 8, true);
  out.set(ascii("WAVE"), 8);
  out.set(ascii("fmt "), 12);
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, 24000, true);
  view.setUint32(28, 48000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  out.set(list, 36);
  out.set(ascii("data"), 36 + list.length);
  view.setUint32(40 + list.length, opts.streamed ? 0xffffffff : data.length, true);
  out.set(data, 44 + list.length);
  return out;
}

function ascii(s: string) {
  return [...s].map((c) => c.charCodeAt(0));
}
