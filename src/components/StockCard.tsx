import { useState } from "react";
import type { Stock } from "../types";
import Sparkline from "./Sparkline";

interface StockCardProps {
  stock: Stock;
}

const currency = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const compact = (n: number | null): string => {
  if (n == null) return "—";
  if (Math.abs(n) >= 1e12) return `$${(n / 1e12).toFixed(2)}T`;
  if (Math.abs(n) >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `$${(n / 1e6).toFixed(2)}M`;
  return `$${n.toLocaleString("en-US")}`;
};

const compactVol = (n: number | null): string => {
  if (n == null) return "—";
  if (Math.abs(n) >= 1e9) return `${(n / 1e9).toFixed(2)}B`;
  if (Math.abs(n) >= 1e6) return `${(n / 1e6).toFixed(2)}M`;
  if (Math.abs(n) >= 1e3) return `${(n / 1e3).toFixed(2)}K`;
  return `${n}`;
};

const timeAgo = (epochSeconds: number): string => {
  const diff = Date.now() / 1000 - epochSeconds;
  if (diff < 3600) return `${Math.max(1, Math.round(diff / 60))}m ago`;
  if (diff < 86400) return `${Math.round(diff / 3600)}h ago`;
  return `${Math.round(diff / 86400)}d ago`;
};

/**
 * StockCard — a recommended-equity detail board with an AI catalyst citation
 * card and an expandable drawer that unrolls fundamentals + nested news.
 */
export default function StockCard({ stock }: StockCardProps) {
  const [open, setOpen] = useState(false);
  const positive = stock.changePercent >= 0;
  const accent = positive ? "text-emerald-400" : "text-rose-400";

  const tagStyle =
    stock.tag === "MOMENTUM"
      ? "bg-emerald-500/15 text-emerald-300 ring-emerald-500/40"
      : "bg-sky-500/15 text-sky-300 ring-sky-500/40";

  const m = stock.metrics;

  return (
    <article className="group flex flex-col overflow-hidden rounded-2xl border border-slate-800/80 bg-slate-900/40 backdrop-blur transition-all duration-300 hover:border-slate-700 hover:bg-slate-900/70 hover:shadow-2xl hover:shadow-black/40">
      <div className="p-5">
        {/* Header line: ticker + status tag */}
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <h3 className="font-mono text-lg font-bold tracking-tight text-slate-50">
                {stock.ticker}
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider ring-1 ${tagStyle}`}
              >
                {stock.tag}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-400" title={stock.companyName}>
              {stock.companyName}
            </p>
          </div>
        </div>

        {/* Pricing block + sparkline */}
        <div className="mt-4 flex items-end justify-between gap-3">
          <div>
            <div className="font-mono text-2xl font-bold tracking-tight text-slate-50">
              ${currency(stock.price)}
            </div>
            <div className={`mt-0.5 font-mono text-xs font-semibold ${accent}`}>
              {positive ? "▲ +" : "▼ "}
              {currency(stock.change)} ({positive ? "+" : ""}
              {stock.changePercent.toFixed(2)}%)
            </div>
          </div>
          <Sparkline
            data={stock.trend}
            width={120}
            height={44}
            positive={positive}
            showPulse
            className="shrink-0"
          />
        </div>

        {/* AI catalyst citation card */}
        <blockquote className="mt-4 rounded-xl border-l-2 border-emerald-500/60 bg-slate-950/60 px-3.5 py-3">
          <div className="mb-1 flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-widest text-emerald-400/80">
            <span className="inline-block h-1.5 w-1.5 rounded-full bg-emerald-400" />
            AI Catalyst
          </div>
          <p className="text-[13px] leading-relaxed text-slate-300">{stock.reason}</p>
        </blockquote>
      </div>

      {/* Expandable drawer toggle */}
      <button
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className="flex items-center justify-center gap-1.5 border-t border-slate-800/80 bg-slate-900/30 py-2.5 text-xs font-semibold text-slate-400 transition-colors hover:bg-slate-800/40 hover:text-slate-200"
      >
        {open ? "Hide details" : "Metrics & news"}
        <svg
          className={`h-3.5 w-3.5 transition-transform duration-300 ${open ? "rotate-180" : ""}`}
          viewBox="0 0 20 20"
          fill="currentColor"
        >
          <path
            fillRule="evenodd"
            d="M5.23 7.21a.75.75 0 011.06.02L10 11.17l3.71-3.94a.75.75 0 111.08 1.04l-4.25 4.5a.75.75 0 01-1.08 0l-4.25-4.5a.75.75 0 01.02-1.06z"
            clipRule="evenodd"
          />
        </svg>
      </button>

      {open && (
        <div className="animate-drawer border-t border-slate-800/80 bg-slate-950/40 p-5">
          {/* Financial matrix */}
          <div className="grid grid-cols-2 gap-3">
            <Metric label="Market Cap" value={compact(m.marketCap)} />
            <Metric label="P/E (TTM)" value={m.peRatio != null ? m.peRatio.toFixed(2) : "—"} />
            <Metric label="Volume" value={compactVol(m.volume)} />
            <Metric
              label="52W Range"
              value={
                m.fiftyTwoWeekLow != null && m.fiftyTwoWeekHigh != null
                  ? `$${currency(m.fiftyTwoWeekLow)} – $${currency(m.fiftyTwoWeekHigh)}`
                  : "—"
              }
            />
          </div>

          {/* 52W position bar */}
          {m.fiftyTwoWeekLow != null &&
            m.fiftyTwoWeekHigh != null &&
            m.fiftyTwoWeekHigh > m.fiftyTwoWeekLow && (
              <div className="mt-4">
                <div className="relative h-1.5 w-full rounded-full bg-slate-800">
                  <div
                    className="absolute top-1/2 h-3 w-3 -translate-y-1/2 rounded-full bg-emerald-400 ring-2 ring-slate-950"
                    style={{
                      left: `${Math.min(
                        100,
                        Math.max(
                          0,
                          ((stock.price - m.fiftyTwoWeekLow) /
                            (m.fiftyTwoWeekHigh - m.fiftyTwoWeekLow)) *
                            100,
                        ),
                      )}%`,
                      transform: "translate(-50%, -50%)",
                    }}
                  />
                </div>
                <div className="mt-1 flex justify-between font-mono text-[10px] text-slate-500">
                  <span>52W Low</span>
                  <span>52W High</span>
                </div>
              </div>
            )}

          {/* Nested news list */}
          <div className="mt-5">
            <div className="mb-2 text-[10px] font-semibold uppercase tracking-widest text-slate-500">
              Latest news
            </div>
            {stock.news.length === 0 ? (
              <p className="rounded-lg bg-slate-900/60 px-3 py-2.5 text-xs text-slate-500">
                No recent articles available.
              </p>
            ) : (
              <ul className="space-y-2">
                {stock.news.map((a) => (
                  <li key={a.id}>
                    <a
                      href={a.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block rounded-lg border border-slate-800/70 bg-slate-900/50 px-3 py-2.5 transition-colors hover:border-slate-700 hover:bg-slate-900"
                    >
                      <p className="line-clamp-2 text-[13px] font-medium leading-snug text-slate-200">
                        {a.headline}
                      </p>
                      <div className="mt-1.5 flex items-center gap-2 text-[10px] text-slate-500">
                        <span className="rounded bg-slate-800 px-1.5 py-0.5 font-medium text-slate-400">
                          {a.source}
                        </span>
                        <span>·</span>
                        <span className="font-mono">{timeAgo(a.datetime)}</span>
                        <span className="ml-auto text-emerald-400/70">Open ↗</span>
                      </div>
                    </a>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      )}
    </article>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-lg bg-slate-900/60 px-3 py-2.5">
      <div className="text-[10px] font-medium uppercase tracking-wider text-slate-500">
        {label}
      </div>
      <div className="mt-0.5 font-mono text-sm font-semibold text-slate-200">{value}</div>
    </div>
  );
}
