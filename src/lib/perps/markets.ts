/**
 * Perp markets Coupon can list. xStocks use their Pyth feed (Crypto.<SYM>X/USD) and book dividends from the
 * mainnet multiplier; crypto markets use a Pyth feed with no dividend leg.
 * A market is only listed on a cluster when its Pyth price account there is kept fresh (see docs/perps.md).
 */
export interface PerpSpec {
  symbol: string; // on-chain market symbol, e.g. "NVDAx"
  name: string;
  underlying: string;
  feedId: string; // Pyth feed id (hex)
  mint: string; // mainnet mint: xStock (multiplier source for dividends) or the crypto asset (price change and candles)
  kind: "xstock" | "crypto";
  /** Pyth display symbol */
  pythSymbol: string;
  maxLeverage: number;
  category: "Tech" | "Index" | "Consumer" | "Auto" | "Crypto";
}

export const PERP_SPECS: PerpSpec[] = [
  { symbol: "NVDAx", name: "NVIDIA", underlying: "NVDA", feedId: "4244d07890e4610f46bbde67de8f43a4bf8b569eebe904f136b469f148503b7f", mint: "Xsc9qvGR1efVDFGLrVsmkzv3qi45LTBjeUKSPmx9qEh", kind: "xstock", pythSymbol: "Crypto.NVDAX/USD", maxLeverage: 20, category: "Tech" },
  { symbol: "SPYx", name: "S&P 500 ETF", underlying: "SPY", feedId: "2817b78438c769357182c04346fddaad1178c82f4048828fe0997c3c64624e14", mint: "XsoCS1TfEyfFhfvj8EtZ528L3CaKBDBRqRapnBbDF2W", kind: "xstock", pythSymbol: "Crypto.SPYX/USD", maxLeverage: 20, category: "Index" },
  { symbol: "TSLAx", name: "Tesla", underlying: "TSLA", feedId: "47a156470288850a440df3a6ce85a55917b813a19bb5b31128a33a986566a362", mint: "XsDoVfqeBukxuZHWhdvWHBhgEHjGNst4MLodqsJHzoB", kind: "xstock", pythSymbol: "Crypto.TSLAX/USD", maxLeverage: 20, category: "Auto" },
  { symbol: "AAPLx", name: "Apple", underlying: "AAPL", feedId: "978e6cc68a119ce066aa830017318563a9ed04ec3a0a6439010fc11296a58675", mint: "XsbEhLAtcf6HdfpFZ5xEMdqW8nfAvcsP5bdudRLJzJp", kind: "xstock", pythSymbol: "Crypto.AAPLX/USD", maxLeverage: 20, category: "Tech" },
  { symbol: "QQQx", name: "Nasdaq 100 ETF", underlying: "QQQ", feedId: "178a6f73a5aede9d0d682e86b0047c9f333ed0efe5c6537ca937565219c4054d", mint: "Xs8S1uUs1zvS2p7iwtsG3b6fkhpvmwz4GYU3gWAmWHZ", kind: "xstock", pythSymbol: "Crypto.QQQX/USD", maxLeverage: 20, category: "Index" },
  { symbol: "MSFTx", name: "Microsoft", underlying: "MSFT", feedId: "bb723a70af731ab56b9a650eb7e8ac22b7bc07ea77f8670bd1fa9a37bf6df3f5", mint: "XspzcW1PRtgf6Wj92HCiZdjzKCyFekVD8P5Ueh3dRMX", kind: "xstock", pythSymbol: "Crypto.MSFTX/USD", maxLeverage: 20, category: "Tech" },
  { symbol: "GOOGLx", name: "Alphabet", underlying: "GOOGL", feedId: "b911b0329028cd0283e4259c33809d62942bd2716a58084e5f31d64c00b5424e", mint: "XsCPL9dNWBMvFtTmwcCA5v3xWPSMEBCszbQdiLLq6aN", kind: "xstock", pythSymbol: "Crypto.GOOGLX/USD", maxLeverage: 20, category: "Tech" },
  { symbol: "METAx", name: "Meta Platforms", underlying: "META", feedId: "bf3e5871be3f80ab7a4d1f1fd039145179fb58569e159aee1ccd472868ea5900", mint: "Xsa62P5mvPszXL1krVUnU5ar38bBSVcWAB6fmPCo5Zu", kind: "xstock", pythSymbol: "Crypto.METAX/USD", maxLeverage: 20, category: "Tech" },
  { symbol: "AMZNx", name: "Amazon", underlying: "AMZN", feedId: "7148fbe6e493ff2580305c92a8d7f8628c9943b11b9b253aebc24863fec290e8", mint: "Xs3eBt7uRfJX8QUs4suhyU8p2M6DoUDrJyWBa8LLZsg", kind: "xstock", pythSymbol: "Crypto.AMZNX/USD", maxLeverage: 20, category: "Consumer" },
  { symbol: "SOL", name: "Solana", underlying: "SOL", feedId: "ef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d", mint: "So11111111111111111111111111111111111111112", kind: "crypto", pythSymbol: "Crypto.SOL/USD", maxLeverage: 20, category: "Crypto" },
];
export const specBySymbol = (s: string) => PERP_SPECS.find((x) => x.symbol.toLowerCase() === s.toLowerCase());
