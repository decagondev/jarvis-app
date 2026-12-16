/**
 * Reports how long a reply took to start speaking (S26), for the usage dashboard's latency figures. The turn's
 * usage is written as its reply is saved, which can land just after the first sound, so a missing turn is
 * tried again a couple of times. Best effort: a failure is ignored.
 */
export async function reportFirstAudio(
  conversationId: string,
  ms: number,
  fetchImpl: typeof fetch = (i, init) => fetch(i, init),
  wait: (ms: number) => Promise<void> = (d) => new Promise((r) => setTimeout(r, d)),
): Promise<boolean> {
  const body = JSON.stringify({ conversationId, ms: Math.min(120_000, Math.max(0, Math.round(ms))) });
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetchImpl("/api/usage/first-audio", {
        method: "POST",
        headers: { "content-type": "application/json" },
        credentials: "same-origin",
        body,
      });
      if (res.ok) return true;
      if (res.status !== 404) return false;
    } catch {
      return false;
    }
    await wait(1_000 * (attempt + 1));
  }
  return false;
}
