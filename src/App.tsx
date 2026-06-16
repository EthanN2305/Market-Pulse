import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LookupResult, MarketData } from "./types";
import IndexCard from "./components/IndexCard";
import StockCard from "./components/StockCard";

const CACHE_KEY = "market_pulse_payload";
const REFRESH_SECONDS = 60;

type FetchState = "idle" | "loading" | "error";

export default function App() {
  const [data, setData] = useState<MarketData | null>(null);
  const [state, setState] = useState<FetchState>("idle");
  const [offline, setOffline] = useState(false);
  const [lastSync, setLastSync] = useState<Date | null>(null);
  const [query, setQuery] = useState("");
  const [lookupQuery, setLookupQuery] = useState("");
  const [lookupResult, setLookupResult] = useState<LookupResult | null>(null);
  const [lookupState, setLookupState] = useState<FetchState>("idle");
  const [lookupError, setLookupError] = useState<string | null>(null);

  const [autoRefresh, setAutoRefresh] = useState(true);
  const [countdown, setCountdown] = useState(REFRESH_SECONDS);

  const tickRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // ----- Offline-first boot: hydrate from localStorage immediately ---------
  useEffect(() => {
    try {
      const cached = localStorage.getItem(CACHE_KEY);
      if (cached) setData(JSON.parse(cached) as MarketData);
    } catch {
      /* ignore malformed cache */
    }
  }, []);

  // ----- Fetch the unified telemetry payload -------------------------------
  const sync = useCallback(async () => {
    setState("loading");
    try {
      const res = await fetch("/api/market-data", { cache: "no-store" });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const payload = (await res.json()) as MarketData;
      setData(payload);
      setOffline(false);
      setState("idle");
      setLastSync(new Date());
      try {
        localStorage.setItem(CACHE_KEY, JSON.stringify(payload));
      } catch {
        /* storage may be full / blocked */
      }
    } catch {
      setOffline(true);
      setState("error");
    } finally {
      setCountdown(REFRESH_SECONDS);
    }
  }, []);

  const lookup = useCallback(async () => {
    const rawQuery = lookupQuery.trim();
    if (!rawQuery) return;

    setLookupState("loading");
    setLookupError(null);
    try {
      const res = await fetch(`/api/lookup?query=${encodeURIComponent(rawQuery)}`, {
        cache: "no-store",
      });
      if (!res.ok) {
        const payload = await res.json().catch(() => null);
        throw new Error(payload?.error ?? `HTTP ${res.status}`);
      }
      const payload = (await res.json()) as LookupResult;
      setLookupResult(payload);
    } catch (err: any) {
      setLookupResult(null);
      setLookupError(err?.message ?? "Lookup failed.");
    } finally {
      setLookupState("idle");
    }
  }, [lookupQuery]);

  // ----- Initial fetch -----------------------------------------------------
  useEffect(() => {
    void sync();
  }, [sync]);

  // ----- Auto-refresh countdown loop ---------------------------------------
  useEffect(() => {
    if (tickRef.current) clearInterval(tickRef.current);
    if (!autoRefresh) return;
    tickRef.current = setInterval(() => {
      setCountdown((c) => {
        if (c <= 1) {
          void sync();
          return REFRESH_SECONDS;
        }
        return c - 1;
      });
    }, 1000);
    return () => {
      if (tickRef.current) clearInterval(tickRef.current);
    };
  }, [autoRefresh, sync]);

  const isLive = data?.mode === "live";
  const loading = state === "loading";

  const filteredStocks = useMemo(() => {
    if (!data) return [];
    const q = query.trim().toLowerCase();
    if (!q) return data.stocks;
    return data.stocks.filter(
      (s) =>
        s.ticker.toLowerCase().includes(q) ||
        s.companyName.toLowerCase().includes(q),
    );
  }, [data, query]);

  const progressPct = ((REFRESH_SECONDS - countdown) / REFRESH_SECONDS) * 100;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-200 selection:bg-emerald-500/30">
      {/* Ambient cosmic backdrop */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden">
        <div className="absolute -left-40 -top-40 h-96 w-96 rounded-full bg-emerald-500/5 blur-3xl" />
        <div className="absolute -right-40 top-1/3 h-96 w-96 rounded-full bg-sky-500/5 blur-3xl" />
        <div className="absolute bottom-0 left-1/3 h-96 w-96 rounded-full bg-rose-500/5 blur-3xl" />
      </div>

      <div className="relative mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
        {/* ============================ HEADER ============================ */}
        <header className="mb-6">
          <div className="flex flex-col gap-4 rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5 backdrop-blur lg:flex-row lg:items-center lg:justify-between">
            {/* Brand + status banner */}
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-emerald-500/20 to-sky-500/10 ring-1 ring-emerald-500/30">
                <svg className="h-6 w-6 text-emerald-400" viewBox="0 0 32 32" fill="none">
                  <path
                    d="M4 21 L11 14 L16 18 L22 9 L28 13"
                    stroke="currentColor"
                    strokeWidth="2.5"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                  <circle cx="28" cy="13" r="2.5" fill="currentColor" />
                </svg>
              </div>
              <div>
                <h1 className="text-xl font-bold tracking-tight text-slate-50">
                  Market<span className="text-emerald-400">Pulse</span>
                </h1>
                <div className="mt-0.5 flex items-center gap-1.5">
                  <span
                    className={`inline-block h-1.5 w-1.5 rounded-full ${
                      isLive ? "animate-pulse bg-emerald-400" : "bg-amber-400"
                    }`}
                  />
                  <span
                    className={`text-[11px] font-semibold uppercase tracking-wider ${
                      isLive ? "text-emerald-400" : "text-amber-400"
                    }`}
                  >
                    {isLive ? "Live Grounded Feed" : "Deterministic Simulation Fallback"}
                  </span>
                </div>
              </div>
            </div>

            {/* Sync controls */}
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-400">
                <span>Auto-refresh</span>
                <button
                  type="button"
                  onClick={() => setAutoRefresh((a) => !a)}
                  aria-pressed={autoRefresh}
                  className={`relative h-5 w-9 rounded-full transition-colors ${
                    autoRefresh ? "bg-emerald-500/80" : "bg-slate-700"
                  }`}
                >
                  <span
                    className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-transform ${
                      autoRefresh ? "translate-x-4" : "translate-x-0.5"
                    }`}
                  />
                </button>
              </label>

              <div className="hidden font-mono text-xs text-slate-500 sm:block">
                {autoRefresh ? `next ${countdown}s` : "paused"}
              </div>

              <button
                onClick={() => void sync()}
                disabled={loading}
                className="inline-flex items-center gap-2 rounded-lg bg-emerald-500/90 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                <svg
                  className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
                  viewBox="0 0 20 20"
                  fill="currentColor"
                >
                  <path
                    fillRule="evenodd"
                    d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H3.989a.75.75 0 00-.75.75v4.242a.75.75 0 001.5 0v-2.43l.31.31a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39zm1.23-3.723a.75.75 0 00.219-.53V2.929a.75.75 0 00-1.5 0V5.36l-.31-.31A7 7 0 003.239 8.188a.75.75 0 101.448.389A5.5 5.5 0 0113.89 6.11l.311.311h-2.432a.75.75 0 000 1.5h4.243a.75.75 0 00.53-.219z"
                    clipRule="evenodd"
                  />
                </svg>
                {loading ? "Syncing" : "Sync"}
              </button>
            </div>
          </div>

          {/* Linear animated progress sync bar */}
          <div className="mt-2 h-0.5 w-full overflow-hidden rounded-full bg-slate-800/60">
            <div
              className="h-full bg-gradient-to-r from-emerald-500 to-sky-400 transition-[width] duration-1000 ease-linear"
              style={{ width: `${autoRefresh ? progressPct : 0}%` }}
            />
          </div>

          {/* Offline indicator bar */}
          {offline && (
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-2.5 text-amber-300">
              <div className="flex items-center gap-2 text-xs font-medium">
                <svg className="h-4 w-4 shrink-0" viewBox="0 0 20 20" fill="currentColor">
                  <path
                    fillRule="evenodd"
                    d="M8.485 2.495c.673-1.167 2.357-1.167 3.03 0l6.28 10.875c.673 1.167-.17 2.625-1.516 2.625H3.72c-1.347 0-2.189-1.458-1.515-2.625L8.485 2.495zM10 5a.75.75 0 01.75.75v3.5a.75.75 0 01-1.5 0v-3.5A.75.75 0 0110 5zm0 9a1 1 0 100-2 1 1 0 000 2z"
                    clipRule="evenodd"
                  />
                </svg>
                Offline Mode — showing last cached snapshot. Live sync unavailable.
              </div>
              <button
                onClick={() => void sync()}
                className="rounded-md bg-amber-500/20 px-2.5 py-1 text-xs font-semibold text-amber-200 transition-colors hover:bg-amber-500/30"
              >
                Retry
              </button>
            </div>
          )}

          {data && (
            <p className="mt-2 text-[11px] text-slate-500">
              {data.sourceNote}
              {lastSync && (
                <>
                  {" · "}Last sync{" "}
                  <span className="font-mono">{lastSync.toLocaleTimeString()}</span>
                </>
              )}
            </p>
          )}
        </header>

        <section className="mb-8 rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-widest text-emerald-400/70">
                Lookup
              </p>
              <h2 className="text-lg font-bold tracking-tight text-slate-100">
                Review a specific ticker or company
              </h2>
            </div>
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <div className="relative w-full min-w-[220px] sm:w-72">
                <input
                  type="text"
                  value={lookupQuery}
                  onChange={(e) => {
                    setLookupQuery(e.target.value);
                    setLookupError(null);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      void lookup();
                    }
                  }}
                  placeholder="AAPL or Apple Inc."
                  className="w-full rounded-lg border border-slate-800 bg-slate-950/80 py-2 pl-3 pr-3 text-sm text-slate-200 placeholder:text-slate-500 outline-none transition-colors focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20"
                />
              </div>
              <button
                onClick={() => void lookup()}
                disabled={!lookupQuery.trim() || lookupState === "loading"}
                className="inline-flex items-center justify-center rounded-lg bg-emerald-500/90 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-emerald-400 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {lookupState === "loading" ? "Looking up" : "Lookup"}
              </button>
            </div>
          </div>

          {lookupError && (
            <p className="mt-4 text-sm text-rose-300">{lookupError}</p>
          )}

          {lookupResult && (
            <div className="mt-6 rounded-2xl border border-slate-800 bg-slate-950/70 p-5">
              <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <p className="text-sm font-semibold text-slate-200">
                    {lookupResult.companyName} — {lookupResult.ticker}
                  </p>
                  <p className="text-xs uppercase tracking-[0.18em] text-slate-500">
                    {lookupResult.sourceNote}
                  </p>
                </div>
                <div className="rounded-2xl bg-slate-900/90 px-3 py-2 text-right text-sm text-slate-300">
                  <div className="font-semibold text-slate-100">
                    ${lookupResult.currentPrice.toFixed(2)}
                  </div>
                  <div className="text-slate-400">
                    {lookupResult.change >= 0 ? "+" : ""}
                    {lookupResult.change.toFixed(2)} ({lookupResult.changePercent.toFixed(2)}%)
                  </div>
                </div>
              </div>

              <div className="mt-4 grid gap-4 sm:grid-cols-3">
                <div className="rounded-2xl bg-slate-900/80 px-4 py-3 text-sm text-slate-300">
                  <div className="text-[11px] uppercase tracking-[0.22em] text-slate-500">Recommendation</div>
                  <div className="mt-2 font-semibold text-slate-100">{lookupResult.recommendation}</div>
                </div>
                <div className="rounded-2xl bg-slate-900/80 px-4 py-3 text-sm text-slate-300">
                  <div className="text-[11px] uppercase tracking-[0.22em] text-slate-500">P/E</div>
                  <div className="mt-2 font-semibold text-slate-100">
                    {lookupResult.metrics.peRatio ?? "N/A"}
                  </div>
                </div>
                <div className="rounded-2xl bg-slate-900/80 px-4 py-3 text-sm text-slate-300">
                  <div className="text-[11px] uppercase tracking-[0.22em] text-slate-500">Market Cap</div>
                  <div className="mt-2 font-semibold text-slate-100">
                    {lookupResult.metrics.marketCap
                      ? `$${(lookupResult.metrics.marketCap / 1_000_000_000).toFixed(1)}B`
                      : "N/A"}
                  </div>
                </div>
              </div>

              <div className="mt-4 rounded-2xl bg-slate-900/80 p-4 text-sm leading-6 text-slate-200">
                {lookupResult.review}
              </div>
            </div>
          )}
        </section>

        {/* Empty / first-load skeleton */}
        {!data && (
          <div className="flex h-64 items-center justify-center rounded-2xl border border-slate-800/80 bg-slate-900/40">
            <div className="flex items-center gap-3 text-slate-400">
              <svg className="h-5 w-5 animate-spin" viewBox="0 0 20 20" fill="currentColor">
                <path
                  fillRule="evenodd"
                  d="M15.312 11.424a5.5 5.5 0 01-9.201 2.466l-.312-.311h2.433a.75.75 0 000-1.5H3.989a.75.75 0 00-.75.75v4.242a.75.75 0 001.5 0v-2.43l.31.31a7 7 0 0011.712-3.138.75.75 0 00-1.449-.39z"
                  clipRule="evenodd"
                />
              </svg>
              Establishing market telemetry…
            </div>
          </div>
        )}

        {data && (
          <>
            {/* ==================== SECTION A: INDICES ==================== */}
            <section className="mb-8">
              <SectionHeading
                eyebrow="Section A"
                title="Market Index Indicators"
                count={data.indices.length}
              />
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.indices.map((idx) => (
                  <div key={idx.id} className="animate-fade-rise">
                    <IndexCard index={idx} />
                  </div>
                ))}
              </div>
            </section>

            {/* ============= SECTION B: AI RECOMMENDATIONS ============= */}
            <section>
              <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <SectionHeading
                  eyebrow="Section B"
                  title="AI Recommendations"
                  count={filteredStocks.length}
                  inline
                />
                {/* Search filter */}
                <div className="relative w-full sm:w-72">
                  <svg
                    className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500"
                    viewBox="0 0 20 20"
                    fill="currentColor"
                  >
                    <path
                      fillRule="evenodd"
                      d="M9 3.5a5.5 5.5 0 100 11 5.5 5.5 0 000-11zM2 9a7 7 0 1112.452 4.391l3.328 3.329a.75.75 0 11-1.06 1.06l-3.329-3.328A7 7 0 012 9z"
                      clipRule="evenodd"
                    />
                  </svg>
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Filter by ticker or company…"
                    className="w-full rounded-lg border border-slate-800 bg-slate-900/60 py-2 pl-9 pr-3 text-sm text-slate-200 placeholder:text-slate-500 outline-none transition-colors focus:border-emerald-500/60 focus:ring-2 focus:ring-emerald-500/20"
                  />
                </div>
              </div>

              {filteredStocks.length === 0 ? (
                <div className="rounded-2xl border border-slate-800/80 bg-slate-900/40 px-6 py-12 text-center text-sm text-slate-500">
                  No recommendations match “{query}”.
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                  {filteredStocks.map((stock) => (
                    <div key={stock.ticker} className="animate-fade-rise">
                      <StockCard stock={stock} />
                    </div>
                  ))}
                </div>
              )}
            </section>

            <footer className="mt-12 border-t border-slate-800/60 pt-6 text-center text-[11px] text-slate-600">
              MarketPulse · For informational purposes only — not investment advice.
              Data may be simulated when live feeds are unavailable.
            </footer>
          </>
        )}
      </div>
    </div>
  );
}

function SectionHeading({
  eyebrow,
  title,
  count,
  inline,
}: {
  eyebrow: string;
  title: string;
  count: number;
  inline?: boolean;
}) {
  return (
    <div className={inline ? "" : "mb-4"}>
      <div className="text-[10px] font-semibold uppercase tracking-widest text-emerald-400/70">
        {eyebrow}
      </div>
      <h2 className="flex items-center gap-2 text-lg font-bold tracking-tight text-slate-100">
        {title}
        <span className="rounded-full bg-slate-800 px-2 py-0.5 font-mono text-xs font-medium text-slate-400">
          {count}
        </span>
      </h2>
    </div>
  );
}
