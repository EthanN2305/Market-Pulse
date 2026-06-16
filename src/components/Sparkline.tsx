import { useId, useMemo } from "react";
import type { TrendPoint } from "../types";

interface SparklineProps {
  data: TrendPoint[];
  width?: number;
  height?: number;
  /** Drives line + gradient color. */
  positive?: boolean;
  /** Show the pulsing glow node at the terminal trade point. */
  showPulse?: boolean;
  /** Vertical breathing room (px) so the stroke never clips at the bounds. */
  padding?: number;
  className?: string;
}

/**
 * Sparkline — a lightweight inline SVG trend chart.
 *
 * Points are mapped relative to the series' mathematical high/low with strict
 * inner padding so the stroke and pulse node never clip against the viewBox.
 * The area beneath the line is filled with a custom vertical linear gradient,
 * and the latest trade point carries an animated `animate-ping` glow.
 */
export default function Sparkline({
  data,
  width = 120,
  height = 40,
  positive = true,
  showPulse = false,
  padding = 4,
  className,
}: SparklineProps) {
  const uid = useId().replace(/[:]/g, "");
  const stroke = positive ? "#10b981" : "#f43f5e"; // emerald-500 / rose-500

  const { linePath, areaPath, lastX, lastY, hasData } = useMemo(() => {
    const closes = data?.map((d) => d.close).filter((n) => Number.isFinite(n)) ?? [];
    if (closes.length < 2) {
      const midY = height / 2;
      return {
        linePath: `M0 ${midY} L${width} ${midY}`,
        areaPath: "",
        lastX: width,
        lastY: midY,
        hasData: false,
      };
    }

    const min = Math.min(...closes);
    const max = Math.max(...closes);
    const span = max - min || 1; // guard against flat series

    const innerW = width;
    const innerH = height - padding * 2;
    const stepX = innerW / (closes.length - 1);

    const coords = closes.map((c, i) => {
      const x = i * stepX;
      // Invert Y (SVG origin top-left); clamp inside padded bounds.
      const y = padding + innerH - ((c - min) / span) * innerH;
      return [round(x), round(y)] as const;
    });

    const line = coords
      .map(([x, y], i) => `${i === 0 ? "M" : "L"}${x} ${y}`)
      .join(" ");

    const [fx] = coords[0];
    const [lx, ly] = coords[coords.length - 1];
    const area = `${line} L${lx} ${height} L${fx} ${height} Z`;

    return { linePath: line, areaPath: area, lastX: lx, lastY: ly, hasData: true };
  }, [data, width, height, padding]);

  const gradientId = `spark-grad-${uid}`;

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      className={className}
      preserveAspectRatio="none"
      role="img"
      aria-label={positive ? "Upward price trend" : "Downward price trend"}
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={stroke} stopOpacity="0.32" />
          <stop offset="100%" stopColor={stroke} stopOpacity="0" />
        </linearGradient>
      </defs>

      {hasData && areaPath && <path d={areaPath} fill={`url(#${gradientId})`} />}

      <path
        d={linePath}
        fill="none"
        stroke={stroke}
        strokeWidth={1.75}
        strokeLinecap="round"
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
      />

      {hasData && (
        <g>
          {showPulse && (
            <circle
              cx={lastX}
              cy={lastY}
              r={3.2}
              fill={stroke}
              className="animate-ping"
              opacity={0.7}
            />
          )}
          <circle cx={lastX} cy={lastY} r={2.2} fill={stroke} />
        </g>
      )}
    </svg>
  );
}

function round(n: number): number {
  return Math.round(n * 100) / 100;
}
