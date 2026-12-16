// Server-Sent Events framing (https://html.spec.whatwg.org/multipage/server-sent-events.html), pure and
// incremental: used by the Worker to read provider streams and by the client to read /api/chat.

export type SseMessage = { event: string; data: string };

/** Splits a byte stream into SSE messages. Handles CRLF/LF, split chunks, comments and multi-line data. */
export async function* decodeSse(stream: ReadableStream<Uint8Array>): AsyncGenerator<SseMessage> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event = "";
  let data: string[] = [];
  const flush = () => {
    const msg = data.length > 0 ? { event: event || "message", data: data.join("\n") } : null;
    event = "";
    data = [];
    return msg;
  };
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) {
        buffer += decoder.decode();
        break;
      }
      buffer += decoder.decode(value, { stream: true });
      let nl = buffer.search(/\r\n|\r|\n/);
      while (nl >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + (buffer.startsWith("\r\n", nl) ? 2 : 1));
        if (line === "") {
          const msg = flush();
          if (msg) yield msg;
        } else if (!line.startsWith(":")) {
          const i = line.indexOf(":");
          const field = i < 0 ? line : line.slice(0, i);
          const val = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "");
          if (field === "event") event = val;
          else if (field === "data") data.push(val);
        }
        nl = buffer.search(/\r\n|\r|\n/);
      }
    }
    if (buffer.startsWith("data:")) data.push(buffer.slice(5).replace(/^ /, ""));
    const last = flush();
    if (last) yield last;
  } finally {
    reader.releaseLock();
  }
}

/** One SSE frame. `data` is JSON-encoded so it never contains a raw newline. */
export const encodeSse = (event: string, data: unknown) => `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
