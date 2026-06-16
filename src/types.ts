// Shared TypeScript interfaces used by both the Express backend and the React SPA.

/** A single OHLC-lite point used to draw sparkline trend lines. */
export interface TrendPoint {
  /** ISO date (yyyy-mm-dd) for the trading day. */
  date: string;
  /** Closing price for the day. */
  close: number;
}

/** A market index summary (S&P 500, NASDAQ, Dow Jones). */
export interface MarketIndex {
  /** Internal id, e.g. "sp500" | "nasdaq" | "dow". */
  id: string;
  /** Display name, e.g. "S&P 500". */
  name: string;
  /** Short badge symbol, e.g. ".INX" | ".IXIC" | ".DJI". */
  badge: string;
  /** Underlying Yahoo Finance symbol, e.g. "^GSPC". */
  symbol: string;
  /** Latest index level. */
  price: number;
  /** Absolute point change vs. previous close. */
  change: number;
  /** Percentage change vs. previous close. */
  changePercent: number;
  /** 10-day trend used by the sparkline. */
  trend: TrendPoint[];
}

/** A single news article attached to a recommended equity. */
export interface NewsArticle {
  id: string;
  headline: string;
  url: string;
  source: string;
  /** Unix epoch seconds. */
  datetime: number;
  summary?: string;
}

/** Per-equity fundamental metrics rendered inside the expandable drawer. */
export interface StockMetrics {
  marketCap: number | null;
  peRatio: number | null;
  volume: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

/** A fully-resolved recommended equity. */
export interface Stock {
  ticker: string;
  companyName: string;
  /** Google-grounded (or simulated) catalyst explanation. */
  reason: string;
  price: number;
  change: number;
  changePercent: number;
  /** "RECOMMENDED" for steady picks, "MOMENTUM" when up sharply. */
  tag: "RECOMMENDED" | "MOMENTUM";
  metrics: StockMetrics;
  trend: TrendPoint[];
  news: NewsArticle[];
}

/** Top-level payload returned by GET /api/market-data. */
export interface MarketData {
  /** ISO timestamp the payload was generated. */
  generatedAt: string;
  /** "live" when Gemini grounding produced the picks, "simulation" otherwise. */
  mode: "live" | "simulation";
  /** Human-readable note about the data source state. */
  sourceNote: string;
  indices: MarketIndex[];
  stocks: Stock[];
}

/** Lookup result returned by GET /api/lookup. */
export interface LookupResult {
  ticker: string;
  companyName: string;
  currentPrice: number;
  change: number;
  changePercent: number;
  recommendation: string;
  review: string;
  metrics: StockMetrics;
  sourceNote: string;
}

/** The minimal AI screening result before pricing enrichment. */
export interface ScreenPick {
  ticker: string;
  companyName: string;
  reason: string;
}
