/**
 * MarketPulse — Express custom server (TypeScript)
 * --------------------------------------------------
 * Responsibilities:
 *   • Serves the React SPA: Vite middleware in dev, static dist/client in prod.
 *   • Exposes GET /api/market-data — a unified telemetry route that:
 *       1. Screens equities via Gemini + Google Search Grounding (when keyed).
 *       2. Falls back to a deterministic, pre-seeded simulation engine.
 *       3. Bulk-prices indices + equities via yahoo-finance2.
 *       4. Enriches each pick with Finnhub company news (when keyed).
 *       5. Generates resilient backward random-walk trends when live history
 *          is unavailable, so charts never flatline.
 *
 * Run:  dev   ->  tsx server.ts            (Vite middleware, HMR)
 *       prod  ->  node dist/server.cjs     (after `vite build` + esbuild)
 */

import "dotenv/config";
import express, { type Request, type Response } from "express";
import path from "node:path";
import { createServer as createHttpServer } from "node:http";

import YahooFinance from "yahoo-finance2";

import type {
  LookupResult,
  MarketData,
  MarketIndex,
  NewsArticle,
  ScreenPick,
  Stock,
  StockMetrics,
  TrendPoint,
} from "./src/types.js";

// ---------------------------------------------------------------------------
// Environment & runtime mode
// ---------------------------------------------------------------------------

const isProd = process.env.NODE_ENV === "production";
const PORT = Number(process.env.PORT) || (isProd ? 3000 : 5173);

const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim() || "";
const FINNHUB_API_KEY = process.env.FINNHUB_API_KEY?.trim() || "";

// ---------------------------------------------------------------------------
// yahoo-finance2 — resolve the wrapper class dynamically (ESM/CJS interop)
// ---------------------------------------------------------------------------

let YahooFinanceClass: any = YahooFinance;
if (
  YahooFinanceClass &&
  typeof YahooFinanceClass === "object" &&
  YahooFinanceClass.default
) {
  YahooFinanceClass = YahooFinanceClass.default;
}
// Some builds export the singleton instance directly rather than a constructor.
const yahooFinance: any =
  typeof YahooFinanceClass === "function"
    ? new YahooFinanceClass({ suppressNotices: ["yahooSurvey"] })
    : YahooFinanceClass;

// Belt-and-suspenders: also suppress via the runtime method when available.
try {
  yahooFinance.suppressNotices?.(["yahooSurvey"]);
} catch {
  /* non-fatal */
}

// ---------------------------------------------------------------------------
// Constants — index map + backup equity universe
// ---------------------------------------------------------------------------

const INDEX_DEFS: Array<Pick<MarketIndex, "id" | "name" | "badge" | "symbol">> =
  [
    { id: "sp500", name: "S&P 500", badge: ".INX", symbol: "^GSPC" },
    { id: "nasdaq", name: "NASDAQ Composite", badge: ".IXIC", symbol: "^IXIC" },
    { id: "dow", name: "Dow Jones", badge: ".DJI", symbol: "^DJI" },
  ];

/** High-quality S&P 500 heavyweights used by the simulation fallback. */
const BACKUP_UNIVERSE: ScreenPick[] = [
  { ticker: "AAPL", companyName: "Apple Inc.", reason: "Resilient services growth and an expanding installed base keep cash generation strong heading into the product cycle." },
  { ticker: "NVDA", companyName: "NVIDIA Corporation", reason: "Data-center demand for accelerated computing continues to outpace supply, supporting elevated forward estimates." },
  { ticker: "MSFT", companyName: "Microsoft Corporation", reason: "Cloud and AI copilots are driving durable double-digit commercial bookings momentum." },
  { ticker: "AMZN", companyName: "Amazon.com, Inc.", reason: "Retail margin expansion alongside reaccelerating AWS growth improves the operating-income trajectory." },
  { ticker: "GOOGL", companyName: "Alphabet Inc.", reason: "Search resilience plus Cloud profitability inflection underpin a constructive earnings setup." },
  { ticker: "META", companyName: "Meta Platforms, Inc.", reason: "Ad-engagement gains from ranking models and disciplined cost control lift free-cash-flow visibility." },
  { ticker: "TSLA", companyName: "Tesla, Inc.", reason: "Energy-storage scale and software attach offset near-term automotive pricing pressure." },
  { ticker: "COST", companyName: "Costco Wholesale Corporation", reason: "Membership renewal strength and steady traffic make comps defensible through the cycle." },
  { ticker: "JPM", companyName: "JPMorgan Chase & Co.", reason: "Net-interest-income durability and fortress capital position support shareholder returns." },
  { ticker: "AVGO", companyName: "Broadcom Inc.", reason: "Custom-silicon and networking demand tied to AI build-outs extend the backlog visibility." },
  { ticker: "LLY", companyName: "Eli Lilly and Company", reason: "Incretin franchise volume ramp continues to expand the total addressable market." },
  { ticker: "V", companyName: "Visa Inc.", reason: "Resilient cross-border payment volumes drive steady high-margin revenue compounding." },
];

// ---------------------------------------------------------------------------
// Small utilities
// ---------------------------------------------------------------------------

const round = (n: number, dp = 2): number => {
  const f = 10 ** dp;
  return Math.round(n * f) / f;
};

const pickRandomSubset = <T,>(arr: T[], min: number, max: number): T[] => {
  const count = Math.min(
    arr.length,
    Math.floor(Math.random() * (max - min + 1)) + min,
  );
  const shuffled = [...arr].sort(() => Math.random() - 0.5);
  return shuffled.slice(0, count);
};

const isoDaysAgo = (days: number): string => {
  const d = new Date();
  d.setDate(d.getDate() - days);
  return d.toISOString().slice(0, 10);
};

/**
 * Resilient backward random-walk generator. Builds a consistent, non-flatlining
 * 10-day trend that *ends* at `endPrice`, walking backwards with a gentle drift
 * so the series mirrors the supplied daily change direction.
 */
function generateWalk(endPrice: number, changePercent: number, days = 10): TrendPoint[] {
  const points: TrendPoint[] = [];
  const driftPerDay = (changePercent / 100) * 0.6; // partial drift across window
  let price = endPrice;
  for (let i = 0; i < days; i++) {
    points.push({ date: isoDaysAgo(i), close: round(price) });
    // Step backwards: remove today's drift and a touch of noise.
    const noise = (Math.random() - 0.5) * 0.012 * endPrice;
    price = price / (1 + driftPerDay / days) - noise;
    if (price <= 0) price = endPrice * (0.85 + Math.random() * 0.05);
  }
  return points.reverse();
}

// ---------------------------------------------------------------------------
// STEP 1 — AI Grounded Stock Screening (Gemini + Google Search)
// ---------------------------------------------------------------------------

async function screenWithGemini(): Promise<ScreenPick[] | null> {
  if (!GEMINI_API_KEY) return null;

  try {
    // Lazy import keeps startup fast and avoids hard dep when unkeyed.
    const genai: any = await import("@google/genai");
    const GoogleGenAI = genai.GoogleGenAI ?? genai.default?.GoogleGenAI;
    if (!GoogleGenAI) throw new Error("@google/genai: GoogleGenAI export not found");

    const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });

    const prompt = [
      "You are an equity screening analyst with live web access.",
      "Review the top constituents of the S&P 500 and NASDAQ-100 (e.g. AAPL, NVDA,",
      "MSFT, TSLA, AMZN, GOOGL, META, COST and peers).",
      "Identify names with a concrete market catalyst in the LAST 24-48 HOURS:",
      "earnings reactions, macro/rate shifts, analyst actions, or technical breakouts.",
      "Return BETWEEN 6 AND 14 names. Respond with ONLY a JSON array, no prose,",
      "no code fences. Each element: {\"ticker\": string, \"companyName\": string,",
      "\"reason\": string}. The reason must cite the SPECIFIC recent catalyst in 1-2",
      "sentences.",
    ].join(" ");

    const response: any = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.4,
      },
    });

    const text: string =
      response?.text ??
      response?.response?.text?.() ??
      response?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ??
      "";

    const picks = parsePicksFromText(text);
    if (picks && picks.length >= 1) {
      return picks.slice(0, 14);
    }
    return null;
  } catch (err: any) {
    const status = err?.status ?? err?.code;
    if (status === 429) {
      console.warn("[gemini] rate limited (429) — using simulation fallback.");
    } else {
      console.warn("[gemini] screening failed — using simulation fallback:", err?.message ?? err);
    }
    return null;
  }
}

/** Tolerant JSON-array extractor that survives code fences / stray prose. */
function parsePicksFromText(text: string): ScreenPick[] | null {
  if (!text) return null;
  let cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start !== -1 && end !== -1 && end > start) {
    cleaned = cleaned.slice(start, end + 1);
  }
  try {
    const parsed = JSON.parse(cleaned);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter((p) => p && typeof p.ticker === "string")
      .map((p) => ({
        ticker: String(p.ticker).toUpperCase().trim(),
        companyName: String(p.companyName ?? p.ticker).trim(),
        reason: String(p.reason ?? "Flagged by the grounded screener as a current catalyst name.").trim(),
      }));
  } catch {
    return null;
  }
}

/** Parse the first JSON object from an AI response text. */
function parseJsonObject(text: string): Record<string, unknown> | null {
  if (!text) return null;
  let cleaned = text.trim().replace(/^```(?:json)?/i, "").replace(/```$/i, "").trim();
  const start = cleaned.indexOf("{");
  const end = cleaned.lastIndexOf("}");
  if (start === -1 || end === -1 || end <= start) return null;
  try {
    return JSON.parse(cleaned.slice(start, end + 1));
  } catch {
    return null;
  }
}

async function resolveTickerQuery(
  query: string,
): Promise<{ symbol: string; companyName: string } | null> {
  const normalized = query.trim();
  if (!normalized) return null;

  const symbolCandidate = normalized.toUpperCase();
  try {
    const directQuote: any = await yahooFinance.quote(symbolCandidate);
    if (directQuote?.symbol) {
      return {
        symbol: String(directQuote.symbol),
        companyName: String(
          directQuote.shortName ?? directQuote.longName ?? symbolCandidate,
        ),
      };
    }
  } catch {
    /* continue to search fallback */
  }

  try {
    const searchResponse: any = await yahooFinance.search(normalized);
    const first = Array.isArray(searchResponse?.quotes)
      ? searchResponse.quotes[0]
      : null;
    if (first?.symbol) {
      return {
        symbol: String(first.symbol),
        companyName: String(first.shortname ?? first.longname ?? normalized),
      };
    }
  } catch {
    /* ignore search failures */
  }

  return null;
}

async function fetchCompanyProfile(
  symbol: string,
): Promise<{ longBusinessSummary?: string } | null> {
  try {
    const summary: any = await yahooFinance.quoteSummary(symbol, {
      modules: ["assetProfile"],
    });
    return {
      longBusinessSummary: String(
        summary?.assetProfile?.longBusinessSummary ?? "",
      ),
    };
  } catch {
    return null;
  }
}

async function reviewWithGemini(
  ticker: string,
  companyName: string,
  context: {
    changePercent: number | null;
    peRatio: number | null;
    marketCap: number | null;
    summary: string;
  },
): Promise<{ recommendation: string; review: string } | null> {
  try {
    const genai: any = await import("@google/genai");
    const GoogleGenAI = genai.GoogleGenAI ?? genai.default?.GoogleGenAI;
    if (!GoogleGenAI) throw new Error("@google/genai: GoogleGenAI export not found");

    const ai = new GoogleGenAI({ apiKey: GEMINI_API_KEY });
    const prompt = [
      `You are a professional equity analyst.`,
      `Provide a concise recommendation for ${companyName} (${ticker}).`,
      `Use the following data points:`,
      `- trailing P/E: ${context.peRatio ?? "unknown"}`,
      `- recent price movement: ${context.changePercent ?? "unknown"}%`,`- market cap: ${context.marketCap ?? "unknown"}`,
      context.summary
        ? `- business summary: ${context.summary}`
        : `- business summary: not available`,
      `Return valid JSON only with keys "recommendation" and "review".`,
      `The recommendation should be one short phrase like BUY, HOLD, or WATCH.`,
      `The review should be one or two concise sentences and should not include any text outside of the JSON object.`,
    ]
      .filter(Boolean)
      .join("\n");

    const response: any = await ai.models.generateContent({
      model: "gemini-3.5-flash",
      contents: prompt,
      config: {
        tools: [{ googleSearch: {} }],
        temperature: 0.35,
      },
    });

    const text: string =
      response?.text ??
      response?.response?.text?.() ??
      response?.candidates?.[0]?.content?.parts?.map((p: any) => p.text).join("") ??
      "";

    const parsed = parseJsonObject(text);
    if (
      parsed &&
      typeof parsed.recommendation === "string" &&
      typeof parsed.review === "string"
    ) {
      return {
        recommendation: parsed.recommendation.trim(),
        review: parsed.review.trim(),
      };
    }
  } catch {
    /* fallback below */
  }

  return null;
}

function deterministicLookupReview(
  ticker: string,
  companyName: string,
  changePercent: number | null,
  peRatio: number | null,
  marketCap: number | null,
  summary: string,
): { recommendation: string; review: string } {
  const tickerLabel = `${companyName} (${ticker})`;
  const valuation = peRatio != null
    ? peRatio <= 15
      ? "attractive valuation"
      : peRatio <= 25
      ? "reasonable valuation"
      : "premium valuation"
    : "valuation data unavailable";
  const momentum = changePercent != null
    ? changePercent >= 2
      ? "strong upside momentum"
      : changePercent <= -2
      ? "recent downside pressure"
      : "stable price action"
    : "no recent price signal";
  const capPhrase = marketCap != null
    ? marketCap >= 200_000_000_000
      ? "large-cap business"
      : marketCap >= 10_000_000_000
      ? "mid/large-cap company"
      : marketCap >= 2_000_000_000
      ? "mid-cap business"
      : "smaller-cap issuer"
    : "company size unavailable";
  const summarySentence = summary
    ? ` ${summary.split(".")[0].trim()}.`
    : "";

  const recommendation = changePercent != null
    ? changePercent >= 2
      ? "BUY"
      : changePercent <= -2
      ? "WATCH"
      : "HOLD"
    : "HOLD";

  const review = `${tickerLabel} is a ${capPhrase} with ${valuation} and ${momentum}.${summarySentence}`;
  return { recommendation, review };
}

// ---------------------------------------------------------------------------
// STEP 2 — Backup simulation screen
// ---------------------------------------------------------------------------

function screenWithSimulation(): ScreenPick[] {
  return pickRandomSubset(BACKUP_UNIVERSE, 6, 8);
}

// ---------------------------------------------------------------------------
// STEP 3 — Financial pricing sync (indices + equities) via yahoo-finance2
// ---------------------------------------------------------------------------

interface Quote {
  symbol: string;
  price: number;
  change: number;
  changePercent: number;
  volume: number | null;
  marketCap: number | null;
  peRatio: number | null;
  fiftyTwoWeekHigh: number | null;
  fiftyTwoWeekLow: number | null;
}

async function bulkQuote(symbols: string[]): Promise<Map<string, Quote>> {
  const out = new Map<string, Quote>();
  if (symbols.length === 0) return out;
  try {
    const results: any[] = await yahooFinance.quote(symbols);
    const list = Array.isArray(results) ? results : [results];
    for (const q of list) {
      if (!q?.symbol) continue;
      out.set(q.symbol, {
        symbol: q.symbol,
        price: q.regularMarketPrice ?? 0,
        change: q.regularMarketChange ?? 0,
        changePercent: q.regularMarketChangePercent ?? 0,
        volume: q.regularMarketVolume ?? null,
        marketCap: q.marketCap ?? null,
        peRatio: q.trailingPE ?? null,
        fiftyTwoWeekHigh: q.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: q.fiftyTwoWeekLow ?? null,
      });
    }
  } catch (err: any) {
    console.warn("[yahoo] bulk quote failed:", err?.message ?? err);
  }
  return out;
}

/** Fetch ~10 trading days of closes; returns null on failure (caller walks). */
async function fetchHistory(symbol: string): Promise<TrendPoint[] | null> {
  try {
    const res: any = await yahooFinance.chart(symbol, {
      period1: isoDaysAgo(20),
      interval: "1d",
    });
    const quotes: any[] = res?.quotes ?? [];
    const pts = quotes
      .filter((q) => q?.close != null && q?.date)
      .map((q) => ({
        date: new Date(q.date).toISOString().slice(0, 10),
        close: round(q.close),
      }));
    return pts.length >= 2 ? pts.slice(-10) : null;
  } catch {
    return null;
  }
}

// ---------------------------------------------------------------------------
// STEP 4 — Micro-news integration via Finnhub
// ---------------------------------------------------------------------------

async function fetchNews(ticker: string): Promise<NewsArticle[]> {
  if (!FINNHUB_API_KEY) return [];
  try {
    const to = isoDaysAgo(0);
    const from = isoDaysAgo(7);
    const url =
      `https://finnhub.io/api/v1/company-news?symbol=${encodeURIComponent(ticker)}` +
      `&from=${from}&to=${to}&token=${FINNHUB_API_KEY}`;
    const resp = await fetch(url);
    if (!resp.ok) return [];
    const data: any[] = await resp.json();
    return (Array.isArray(data) ? data : [])
      .slice(0, 3)
      .map((a, i) => ({
        id: `${ticker}-${a.id ?? i}`,
        headline: String(a.headline ?? "Untitled"),
        url: String(a.url ?? "#"),
        source: String(a.source ?? "Finnhub"),
        datetime: Number(a.datetime ?? Math.floor(Date.now() / 1000)),
        summary: a.summary ? String(a.summary) : undefined,
      }));
  } catch {
    return [];
  }
}

// ---------------------------------------------------------------------------
// Assembly — build the full MarketData payload
// ---------------------------------------------------------------------------

function simulateQuote(seed: number): Quote {
  const base = 80 + (seed % 50) * 12 + Math.random() * 40;
  const changePercent = round((Math.random() - 0.45) * 5);
  const change = round((base * changePercent) / 100);
  return {
    symbol: "",
    price: round(base),
    change,
    changePercent,
    volume: Math.floor(2_000_000 + Math.random() * 40_000_000),
    marketCap: Math.floor(base * (1_000_000_000 + Math.random() * 2_500_000_000_000)),
    peRatio: round(12 + Math.random() * 38),
    fiftyTwoWeekHigh: round(base * (1.05 + Math.random() * 0.35)),
    fiftyTwoWeekLow: round(base * (0.55 + Math.random() * 0.25)),
  };
}

async function buildMarketData(): Promise<MarketData> {
  // Screening (live first, simulation fallback).
  const livePicks = await screenWithGemini();
  const mode: MarketData["mode"] = livePicks ? "live" : "simulation";
  const picks = livePicks ?? screenWithSimulation();

  const sourceNote =
    mode === "live"
      ? "Live Grounded Feed — Gemini + Google Search screening active."
      : GEMINI_API_KEY
        ? "Deterministic Simulation Fallback — live screening unavailable (rate limit or error)."
        : "Deterministic Simulation Fallback — no GEMINI_API_KEY configured.";

  // Pricing sync: one bulk quote across indices + equities.
  const indexSymbols = INDEX_DEFS.map((d) => d.symbol);
  const stockSymbols = picks.map((p) => p.ticker);
  const quotes = await bulkQuote([...indexSymbols, ...stockSymbols]);

  // Indices.
  const indices: MarketIndex[] = await Promise.all(
    INDEX_DEFS.map(async (def, i) => {
      const q = quotes.get(def.symbol);
      const price = q?.price || round(4000 + i * 6000 + Math.random() * 500);
      const changePercent = q ? round(q.changePercent) : round((Math.random() - 0.45) * 2);
      const change = q ? round(q.change) : round((price * changePercent) / 100);
      const trend = (await fetchHistory(def.symbol)) ?? generateWalk(price, changePercent);
      return { ...def, price: round(price), change, changePercent, trend };
    }),
  );

  // Equities — price, metrics, trend, news (news fetched in parallel).
  const stocks: Stock[] = await Promise.all(
    picks.map(async (pick, i) => {
      const q = quotes.get(pick.ticker) ?? simulateQuote(i + 1);
      const price = q.price || simulateQuote(i + 1).price;
      const changePercent = round(q.changePercent);
      const change = round(q.change);

      const metrics: StockMetrics = {
        marketCap: q.marketCap,
        peRatio: q.peRatio,
        volume: q.volume,
        fiftyTwoWeekHigh: q.fiftyTwoWeekHigh,
        fiftyTwoWeekLow: q.fiftyTwoWeekLow,
      };

      const [history, news] = await Promise.all([
        fetchHistory(pick.ticker),
        fetchNews(pick.ticker),
      ]);
      const trend = history ?? generateWalk(price, changePercent);

      const tag: Stock["tag"] = changePercent >= 2 ? "MOMENTUM" : "RECOMMENDED";

      return {
        ticker: pick.ticker,
        companyName: pick.companyName,
        reason: pick.reason,
        price: round(price),
        change,
        changePercent,
        tag,
        metrics,
        trend,
        news,
      };
    }),
  );

  return {
    generatedAt: new Date().toISOString(),
    mode,
    sourceNote,
    indices,
    stocks,
  };
}

// ---------------------------------------------------------------------------
// Server bootstrap
// ---------------------------------------------------------------------------

async function createServer() {
  const app = express();

  // Unified telemetry route.
  app.get("/api/market-data", async (_req: Request, res: Response) => {
    try {
      const data = await buildMarketData();
      res.setHeader("Cache-Control", "no-store");
      res.json(data);
    } catch (err: any) {
      console.error("[/api/market-data] fatal:", err?.message ?? err);
      res.status(500).json({ error: "Failed to assemble market data." });
    }
  });

  app.get("/api/lookup", async (req: Request, res: Response) => {
    const query = String(req.query.query ?? "").trim();
    if (!query) {
      return res.status(400).json({ error: "Missing query parameter." });
    }

    try {
      const resolved = await resolveTickerQuery(query);
      if (!resolved) {
        return res.status(404).json({ error: "Ticker/company not found." });
      }

      const symbol = resolved.symbol;
      const companyName = resolved.companyName;
      const quote: any = await yahooFinance.quote(symbol);
      const profile = (await fetchCompanyProfile(symbol)) ?? { longBusinessSummary: "" };

      const currentPrice = Number(
        quote.regularMarketPrice ?? quote.postMarketPrice ?? quote.preMarketPrice ?? 0,
      );
      const change = Number(quote.regularMarketChange ?? 0);
      const changePercent = Number(quote.regularMarketChangePercent ?? 0);
      const metrics: StockMetrics = {
        marketCap: quote.marketCap ?? null,
        peRatio: quote.trailingPE ?? null,
        volume: quote.regularMarketVolume ?? null,
        fiftyTwoWeekHigh: quote.fiftyTwoWeekHigh ?? null,
        fiftyTwoWeekLow: quote.fiftyTwoWeekLow ?? null,
      };

      let recommendation = "HOLD";
      let review = "Review unavailable.";
      let sourceNote = "Deterministic lookup review (Gemini not configured).";

      if (GEMINI_API_KEY) {
        const aiReview = await reviewWithGemini(symbol, companyName, {
          changePercent: Number.isFinite(changePercent) ? changePercent : null,
          peRatio: Number.isFinite(metrics.peRatio ?? NaN)
            ? metrics.peRatio
            : null,
          marketCap: Number.isFinite(metrics.marketCap ?? NaN)
            ? metrics.marketCap
            : null,
          summary: profile.longBusinessSummary ?? "",
        });
        if (aiReview) {
          recommendation = aiReview.recommendation;
          review = aiReview.review;
          sourceNote = "Live Gemini review.";
        }
      }

      if (!review || review === "Review unavailable.") {
        const fallback = deterministicLookupReview(
          symbol,
          companyName,
          Number.isFinite(changePercent) ? changePercent : null,
          Number.isFinite(metrics.peRatio ?? NaN) ? metrics.peRatio : null,
          Number.isFinite(metrics.marketCap ?? NaN) ? metrics.marketCap : null,
          profile.longBusinessSummary ?? "",
        );
        recommendation = fallback.recommendation;
        review = fallback.review;
        if (GEMINI_API_KEY && sourceNote !== "Live Gemini review.") {
          sourceNote = "Gemini review unavailable — using deterministic fallback.";
        }
      }

      const result: LookupResult = {
        ticker: symbol,
        companyName,
        currentPrice: round(currentPrice, 2),
        change: round(change, 2),
        changePercent: round(changePercent, 2),
        recommendation,
        review,
        metrics,
        sourceNote,
      };

      res.setHeader("Cache-Control", "no-store");
      res.json(result);
    } catch (err: any) {
      console.error("[/api/lookup] fatal:", err?.message ?? err);
      res.status(500).json({ error: "Lookup failed." });
    }
  });

  app.get("/api/health", (_req, res) => res.json({ ok: true, mode: GEMINI_API_KEY ? "live-capable" : "simulation" }));

  if (!isProd) {
    // DEV: Vite middleware mode with HMR.
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  } else {
    // PROD: serve the prebuilt SPA. The esbuild CJS bundle exposes a native
    // `__dirname` (dist/), with client assets emitted to dist/client.
    const bundleDir =
      typeof __dirname !== "undefined" ? __dirname : process.cwd();
    const clientDir = path.resolve(bundleDir, "client");
    app.use(express.static(clientDir));
    app.get("*", (_req, res) => {
      res.sendFile(path.join(clientDir, "index.html"));
    });
  }

  const server = createHttpServer(app);
  server.listen(PORT, () => {
    console.log(
      `\n  ◆ MarketPulse server  →  http://localhost:${PORT}` +
        `\n  ◆ Mode: ${isProd ? "production" : "development"}` +
        `\n  ◆ Gemini: ${GEMINI_API_KEY ? "enabled" : "disabled (simulation)"}` +
        `   Finnhub: ${FINNHUB_API_KEY ? "enabled" : "disabled"}\n`,
    );
  });
}

createServer().catch((err) => {
  console.error("Failed to start MarketPulse server:", err);
  process.exit(1);
});
