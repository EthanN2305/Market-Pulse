import type { MarketIndex } from "../types";
import Sparkline from "./Sparkline";

interface IndexCardProps {
  index: MarketIndex;
}

const fmt = (n: number) =>
  n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * IndexCard — composite summary card for a market index
 * (S&P 500, NASDAQ, Dow Jones). Shows the badge, level, absolute point change,
 * a directional arrow, and a 120×40 sparkline.
 */
export default function IndexCard({ index }: IndexCardProps) {
  const positive = index.changePercent >= 0;
  const accent = positive ? "text-emerald-400" : "text-rose-400";
  const chipBg = positive
    ? "bg-emerald-500/10 text-emerald-300 ring-emerald-500/30"
    : "bg-rose-500/10 text-rose-300 ring-rose-500/30";

  return (
    <div
      className="group relative overflow-hidden rounded-2xl border border-slate-800/80 bg-slate-900/40 p-5 backdrop-blur transition-all duration-300 hover:border-slate-700 hover:bg-slate-900/70"
    >
      {/* ambient corner glow */}
      <div
        className={`pointer-events-none absolute -right-10 -top-10 h-28 w-28 rounded-full blur-2xl transition-opacity duration-300 ${
          positive ? "bg-emerald-500/10" : "bg-rose-500/10"
        } opacity-0 group-hover:opacity-100`}
      />

      <div className="flex items-start justify-between">
        <div>
          <div className="text-sm font-semibold text-slate-200">{index.name}</div>
          <span className="mt-1 inline-block rounded-md bg-slate-800/80 px-2 py-0.5 font-mono text-[11px] tracking-wide text-slate-400">
            {index.badge}
          </span>
        </div>
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-mono text-xs font-semibold ring-1 ${chipBg}`}
        >
          {positive ? "▲" : "▼"} {Math.abs(index.changePercent).toFixed(2)}%
        </span>
      </div>

      <div className="mt-4 flex items-end justify-between gap-3">
        <div>
          <div className="font-mono text-2xl font-bold tracking-tight text-slate-50">
            {fmt(index.price)}
          </div>
          <div className={`mt-0.5 font-mono text-xs font-medium ${accent}`}>
            {positive ? "+" : ""}
            {fmt(index.change)} pts
          </div>
        </div>
        <Sparkline
          data={index.trend}
          width={120}
          height={40}
          positive={positive}
          showPulse
          className="shrink-0"
        />
      </div>
    </div>
  );
}
