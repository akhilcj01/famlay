/**
 * Per-model capabilities for the OpenAI calls. Pure (no env, no SDK) so callers and tests can ask
 * without touching the network.
 */

/**
 * Whether a model may get the web_search tool. gpt-5-nano (the OPENAI_MODEL default) never does:
 * a nano web-search call takes 11-17s, so it never lands inside the 10s parse budget and only adds
 * tool fees. Other models keep the existing "only when reference data helps" gating.
 */
export function webSearchAllowed(model: string): boolean {
  return !/^gpt-5-nano(?:$|[-_.:@\s])/i.test(model.trim());
}
