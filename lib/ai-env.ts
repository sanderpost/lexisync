/**
 * Environment fallbacks for the OpenAI-compatible AI provider.
 *
 * `AI_GATEWAY_API_KEY` / `AI_GATEWAY_BASE_URL` are deprecated aliases of
 * `OPENAI_API_KEY` / `OPENAI_BASE_URL`. They still work, but each alias logs
 * one deprecation warning per process the first time it is used.
 */

const warned = new Set<string>();

function warnDeprecated(alias: string, replacement: string) {
  if (warned.has(alias)) return;
  warned.add(alias);
  // eslint-disable-next-line no-console
  console.warn(
    `[lexisync] ${alias} is deprecated and will be removed in a future major release; use ${replacement} instead.`,
  );
}

/** Reset the once-per-process warning state (tests). */
export function __resetDeprecatedAiEnvWarnings() {
  warned.clear();
}

/** Env API key: OPENAI_API_KEY, else the deprecated AI_GATEWAY_API_KEY alias. */
export function envAiApiKey(): string | undefined {
  if (process.env.OPENAI_API_KEY) return process.env.OPENAI_API_KEY;
  if (process.env.AI_GATEWAY_API_KEY) {
    warnDeprecated('AI_GATEWAY_API_KEY', 'OPENAI_API_KEY');
    return process.env.AI_GATEWAY_API_KEY;
  }
  return undefined;
}

/** True when an env API key (current name or deprecated alias) is set. Does not warn. */
export function hasEnvAiApiKey(): boolean {
  return Boolean(process.env.OPENAI_API_KEY || process.env.AI_GATEWAY_API_KEY);
}

/** Env base URL: OPENAI_BASE_URL, else the deprecated AI_GATEWAY_BASE_URL alias, else undefined. */
export function envAiBaseUrl(): string | undefined {
  if (process.env.OPENAI_BASE_URL) return process.env.OPENAI_BASE_URL;
  if (process.env.AI_GATEWAY_BASE_URL) {
    warnDeprecated('AI_GATEWAY_BASE_URL', 'OPENAI_BASE_URL');
    return process.env.AI_GATEWAY_BASE_URL;
  }
  return undefined;
}
