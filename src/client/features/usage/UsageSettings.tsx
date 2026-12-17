import { useId, useState } from "react";
import { USAGE_RANGES } from "../../../shared/validators/usage";
import { EmptyState } from "../../components/EmptyState";
import { count, ms, p50p95, seconds, usd } from "./format";
import { exportUrl, type UsageView, useUsage } from "./useUsage";

const RANGE_LABELS: Record<number, string> = {
  7: "Last 7 days",
  30: "Last 30 days",
  90: "Last 90 days",
  365: "Last year",
};

const PROVIDER_LABELS: Record<string, string> = {
  openai: "OpenAI",
  anthropic: "Anthropic",
  openrouter: "OpenRouter",
  groq: "Groq",
  xai: "xAI",
  ollama: "Ollama",
  custom: "Custom",
  "workers-ai": "Workers AI",
  elevenlabs: "ElevenLabs",
  browser: "This browser",
};
const provider = (id: string) => PROVIDER_LABELS[id] ?? id;

/** An estimate with how many events had no price, so a partial sum never passes for the whole. */
function costText(costUsd: number, unpriced: number, events: number) {
  if (unpriced && unpriced === events) return "No price known";
  return unpriced ? `${usd(costUsd)} + ${count(unpriced)} unpriced` : usd(costUsd);
}

function tile(label: string, value: string, note?: string) {
  return (
    <div key={label} className="flex flex-col gap-1 rounded-lg border border-line bg-surface p-3">
      <dt className="text-sm text-muted">{label}</dt>
      <dd className="m-0 text-xl font-semibold tabular-nums">{value}</dd>
      {note && <dd className="m-0 text-xs text-muted">{note}</dd>}
    </div>
  );
}

const th = "px-2 py-1 text-left font-medium text-muted";
const thNum = "px-2 py-1 text-right font-medium text-muted";
const td = "px-2 py-1";
const tdNum = "px-2 py-1 text-right tabular-nums";

function tables(data: UsageView) {
  return (
    <>
      <section aria-labelledby="usage-models" className="flex flex-col gap-2">
        <h3 id="usage-models" className="m-0 text-sm font-semibold">
          By provider and model
        </h3>
        <div className="overflow-x-auto">
          <table aria-labelledby="usage-models" className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={th}>
                  Provider
                </th>
                <th scope="col" className={th}>
                  Model
                </th>
                <th scope="col" className={thNum}>
                  Turns
                </th>
                <th scope="col" className={thNum}>
                  Tokens in / out
                </th>
                <th scope="col" className={thNum}>
                  Est. cost
                </th>
                <th scope="col" className={thNum}>
                  First token p50 / p95
                </th>
                <th scope="col" className={thNum}>
                  Whole reply p50 / p95
                </th>
                <th scope="col" className={thNum}>
                  First audio p50 / p95
                </th>
              </tr>
            </thead>
            <tbody>
              {data.byModel.map((m) => (
                <tr key={`${m.provider}/${m.model}`} className="border-b border-line">
                  <th scope="row" className={`${td} text-left font-normal`}>
                    {provider(m.provider)}
                  </th>
                  <td className={`${td} break-all`}>{m.model}</td>
                  <td className={tdNum}>{count(m.turns)}</td>
                  <td className={tdNum}>
                    {count(m.inputTokens)} / {count(m.outputTokens)}
                  </td>
                  <td className={tdNum}>{costText(m.costUsd, m.unpriced, m.turns)}</td>
                  <td className={tdNum}>{p50p95(m.ttft)}</td>
                  <td className={tdNum}>{p50p95(m.total)}</td>
                  <td className={tdNum}>{p50p95(m.firstAudio)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {data.bySpeech.length > 0 && (
        <section aria-labelledby="usage-speech" className="flex flex-col gap-2">
          <h3 id="usage-speech" className="m-0 text-sm font-semibold">
            Speech on the server
          </h3>
          <div className="overflow-x-auto">
            <table aria-labelledby="usage-speech" className="w-full border-collapse text-sm">
              <thead>
                <tr className="border-b border-line">
                  <th scope="col" className={th}>
                    Engine
                  </th>
                  <th scope="col" className={th}>
                    Use
                  </th>
                  <th scope="col" className={thNum}>
                    Requests
                  </th>
                  <th scope="col" className={thNum}>
                    Amount
                  </th>
                  <th scope="col" className={thNum}>
                    First audio p50 / p95
                  </th>
                  <th scope="col" className={thNum}>
                    Est. cost
                  </th>
                </tr>
              </thead>
              <tbody>
                {data.bySpeech.map((s) => (
                  <tr key={`${s.kind}/${s.engine}`} className="border-b border-line">
                    <th scope="row" className={`${td} text-left font-normal`}>
                      {provider(s.engine)}
                    </th>
                    <td className={td}>{s.kind === "stt" ? "Speech to text" : "Text to speech"}</td>
                    <td className={tdNum}>{count(s.requests)}</td>
                    <td className={tdNum}>
                      {s.kind === "stt" ? seconds(s.audioSeconds) : `${count(s.characters)} characters`}
                    </td>
                    <td className={tdNum}>{s.kind === "tts" ? p50p95(s.firstAudio) : "—"}</td>
                    <td className={tdNum}>{costText(s.costUsd, s.unpriced, s.requests)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
      <section aria-labelledby="usage-days" className="flex flex-col gap-2">
        <h3 id="usage-days" className="m-0 text-sm font-semibold">
          By day
        </h3>
        <div className="overflow-x-auto">
          <table aria-labelledby="usage-days" className="w-full border-collapse text-sm">
            <thead>
              <tr className="border-b border-line">
                <th scope="col" className={th}>
                  Day
                </th>
                <th scope="col" className={thNum}>
                  Turns
                </th>
                <th scope="col" className={thNum}>
                  Tokens in / out
                </th>
                <th scope="col" className={thNum}>
                  Speech requests
                </th>
                <th scope="col" className={thNum}>
                  Est. cost
                </th>
              </tr>
            </thead>
            <tbody>
              {data.byDay.map((d) => (
                <tr key={d.day} className="border-b border-line">
                  <th scope="row" className={`${td} text-left font-normal tabular-nums`}>
                    {d.day}
                  </th>
                  <td className={tdNum}>{count(d.turns)}</td>
                  <td className={tdNum}>
                    {count(d.inputTokens)} / {count(d.outputTokens)}
                  </td>
                  <td className={tdNum}>{count(d.speech)}</td>
                  <td className={tdNum}>{costText(d.costUsd, d.unpriced, d.turns + d.speech)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </>
  );
}

/** Settings → Usage (S26): what each provider and model costs (estimated) and how fast it is. */
export function UsageSettings() {
  const [days, setDays] = useState(30);
  const usage = useUsage(days);
  const rangeId = useId();
  const data = usage.data;
  const empty = data && data.totals.turns === 0 && data.bySpeech.length === 0;

  return (
    <section aria-labelledby="usage-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="usage-heading" className="m-0 text-base font-semibold">
          Usage
        </h2>
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor={rangeId} className="text-sm">
            Period
          </label>
          <select id={rangeId} value={days} onChange={(e) => setDays(Number(e.target.value))}>
            {USAGE_RANGES.map((d) => (
              <option key={d} value={d}>
                {RANGE_LABELS[d]}
              </option>
            ))}
          </select>
          <a className="btn-ghost" href={exportUrl(days)} download>
            Export CSV
          </a>
        </div>
      </div>
      <p className="m-0 text-sm text-muted">
        Costs are estimates from list prices ({data?.pricesAsOf ?? "recent"}), or the provider's own published prices
        where it has them, such as OpenRouter. Discounts, caching and free tiers aren't included, so your provider's
        bill is the real figure. Local models and this browser's voices cost nothing.
      </p>
      {usage.isPending && <p className="m-0 text-muted">Loading usage…</p>}
      {usage.isError && (
        <p role="alert" className="m-0 text-danger">
          {usage.error.message}
        </p>
      )}
      {empty && <EmptyState title="No usage yet">Chat with Jarvis and the numbers show up here.</EmptyState>}
      {data && !empty && (
        <>
          <dl aria-label="Totals" className="m-0 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
            {tile(
              "Turns",
              count(data.totals.turns),
              [
                data.totals.attachments ? `${count(data.totals.attachments)} attachments sent` : "",
                data.totals.regenerations ? `${count(data.totals.regenerations)} regenerated` : "",
                data.totals.edits ? `${count(data.totals.edits)} edited` : "",
              ]
                .filter(Boolean)
                .join(" · ") || undefined,
            )}
            {tile("Tokens in / out", `${count(data.totals.inputTokens)} / ${count(data.totals.outputTokens)}`)}
            {tile(
              "Estimated cost",
              usd(data.totals.costUsd),
              data.totals.unpriced ? `${count(data.totals.unpriced)} without a known price` : undefined,
            )}
            {tile("First token, median", ms(data.totals.ttft.p50), `p95 ${ms(data.totals.ttft.p95)}`)}
            {tile("First audio, median", ms(data.totals.firstAudio.p50), `p95 ${ms(data.totals.firstAudio.p95)}`)}
          </dl>
          {data.truncated && (
            <p className="m-0 text-sm text-muted">Only the newest 20,000 events are counted. Pick a shorter period.</p>
          )}
          {tables(data)}
        </>
      )}
    </section>
  );
}
