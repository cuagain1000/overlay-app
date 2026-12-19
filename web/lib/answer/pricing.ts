// US dollars per million tokens for gemini-3.5-flash-lite. Change both with GEMINI_MODEL.
export function costUsd(inputTokens: number, outputTokens: number): number {
  const inRate = Number(process.env.PRICE_IN_PER_M || 0.3);
  const outRate = Number(process.env.PRICE_OUT_PER_M || 2.5);
  // Dollars per million times tokens is millionths of a dollar, which is what the database keeps.
  return Math.round(inputTokens * inRate + outputTokens * outRate) / 1_000_000;
}
