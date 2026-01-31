export function debugTokens(response, config) {
  if (!config.debug) return;

  const usage = response.usage;
  if (!usage) {
    console.log("⚠ No token usage information returned.");
    return;
  }

  const model = config.model;
  const pricing = config.pricing && config.pricing[model];
  if (!pricing) {
    console.log(`⚠ Price not found for model ${model}. Please set config.pricing.${model}`);
    return;
  }

  const inputTok  = usage.input_tokens ?? usage.prompt_tokens ?? 0;
  const outputTok   = usage.output_tokens ?? usage.completion_tokens ?? 0;
  const cachedTok   = usage.input_tokens_details?.cached_tokens ?? 0;

  const regularInputTok = inputTok - cachedTok;

  // Calculate costs
  const costRegularInput = regularInputTok * pricing.in;    // normal input tokens
  const costCachedInput  = cachedTok * pricing.cached ?? 0;   // cached input tokens
  const costOutput     = outputTok * pricing.out;

  const totalCost = costRegularInput + costCachedInput + costOutput;

  console.log("\n========== DEBUG TOKEN USAGE ==========");
  console.log(`Model:             ${model}`);
  console.log(`Input tokens:      ${inputTok}`);
  console.log(`  Regular input:   ${regularInputTok}`);
  console.log(`  Cached input:    ${cachedTok}`);
  console.log(`Output tokens:     ${outputTok}`);
  console.log(`Estimated cost:    $${totalCost.toFixed(6)}`);
  console.log("=======================================\n");

  return totalCost;
}

export function debugTokensGemini(response, config) {
  if (!config.debug) return;

  // У @google/genai це usageMetadata
  const usage = response.usageMetadata;
  if (!usage) {
    console.log("⚠ No token usage information returned.");
    return;
  }

  const model = config.geminiModel || config.model;
  const pricing = config.pricing && config.pricing[model];
  if (!pricing) {
    console.log(`⚠ Price not found for model ${model}.`);
    return;
  }

  // Gemini поля:
  // promptTokenCount (input)
  // candidatesTokenCount (output)
  // cachedContentTokenCount (cached)
  const inputTok  = usage.promptTokenCount ?? 0;
  const outputTok = usage.candidatesTokenCount ?? 0;
  const cachedTok = usage.cachedContentTokenCount ?? 0;

  const regularInputTok = inputTok - cachedTok;

  // Розрахунок
  const costRegularInput = regularInputTok * (pricing.in || 0);
  const costCachedInput  = cachedTok * (pricing.cached || 0);
  const costOutput       = outputTok * (pricing.out || 0);

  const totalCost = costRegularInput + costCachedInput + costOutput;

  console.log("\n========== GEMINI TOKEN USAGE ==========");
  console.log(`Model:             ${model}`);
  console.log(`Input tokens:      ${inputTok}`);
  console.log(`  Regular input:   ${regularInputTok}`);
  console.log(`  Cached input:    ${cachedTok}`);
  console.log(`Output tokens:     ${outputTok}`);
  console.log(`Estimated cost:    $${totalCost.toFixed(6)}`);
  console.log("========================================\n");

  return totalCost;
}
