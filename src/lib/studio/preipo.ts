/** Official PreStocks mints on Solana (Token-2022). Prices come from Jupiter; multipliers from the mint. */
export const PREIPO = [
  { symbol: "OPENAI", name: "OpenAI", mint: "PreweJYECqtQwBtpxHL171nL2K6umo692gT7Q3rpgF", sector: "AI" },
  { symbol: "SPACEX", name: "SpaceX", mint: "PreANxuXjsy2pvisWWMNB6YaJNzr7681wJJr2rHsfTh", sector: "Aerospace" },
  { symbol: "ANTHROPIC", name: "Anthropic", mint: "Pren1FvFX6J3E4kXhJuCiAD5aDmGEb7qJRncwA8Lkhw", sector: "AI" },
] as const;

export type PreIpoDef = (typeof PREIPO)[number];
