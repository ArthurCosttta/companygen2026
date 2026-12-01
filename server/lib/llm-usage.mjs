export function summarizeLlmUsage(usage, provider) {
  const promptTokens = Number(usage?.prompt_tokens || 0);
  const completionTokens = Number(usage?.completion_tokens || 0);
  const cacheHitTokens = Number(usage?.prompt_cache_hit_tokens || 0);
  const cacheMissTokens = Number(usage?.prompt_cache_miss_tokens || Math.max(0, promptTokens - cacheHitTokens));
  const normalized = { promptTokens, completionTokens, cacheHitTokens, cacheMissTokens,
    prompt_cache_hit_tokens: cacheHitTokens, prompt_cache_miss_tokens: cacheMissTokens };
  if (provider !== 'deepseek' || !usage) return { ...normalized, estimatedCostUsd: null };
  // DeepSeek Chat v3 standard estimate (USD per 1M tokens); provider remains the billing authority.
  return {
    ...normalized,
    estimatedCostUsd: Number(((cacheHitTokens * 0.07 + cacheMissTokens * 0.27 + completionTokens * 1.1) / 1_000_000).toFixed(6)),
    pricingBasis: 'deepseek_chat_estimate',
  };
}
