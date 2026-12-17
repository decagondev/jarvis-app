// Which models can see images (S44). Apart from the attachment rules so the page can check without loading them.
import type { ProviderKind } from "../providers/presets";

const SEES = [
  /^claude-(3|sonnet|opus|haiku)/,
  /gpt-4o|gpt-4\.1|gpt-4-turbo|gpt-4-vision|gpt-5|chatgpt-4o/,
  /(^|\/)o[134](-|$)(?!.*mini$)|o4-mini/,
  /llava|bakllava|-vision|vision-|moondream|minicpm-v|qwen2(\.5)?-?vl|qwen3-vl|gemma-?3|llama-?4|pixtral|mistral-small-3|grok-(4|2-vision)|gemini/,
];
const BLIND = [
  /llama-?3\.[0-3](?!.*vision)|llama-?3(:|-8b|-70b|$)|gpt-3\.5|o[13]-mini|deepseek|mistral(?!-small-3)|mixtral|gpt-oss|qwen2?\.?5?(-coder)?(:|-\d|$)|phi[34]?(:|-|$)|kimi|whisper/,
];

/**
 * Whether a model can see images: the provider's own flag when its model list has one, else known model names.
 * "unknown" models are allowed to try; the provider's own error explains if they can't.
 */
export function visionSupport(
  kind: ProviderKind | string,
  model: string,
  flag?: boolean | null,
): "yes" | "no" | "unknown" {
  if (flag === true) return "yes";
  if (flag === false) return "no";
  const m = model.toLowerCase();
  if (kind === "anthropic" || SEES.some((r) => r.test(m))) return "yes";
  if (BLIND.some((r) => r.test(m))) return "no";
  return "unknown";
}
