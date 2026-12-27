import type { ReactNode } from "react";

interface ChartTooltipRow {
  label: string;
  value: string;
  swatch?: string;
}

export function ChartTooltip({ title, rows }: { title: string; rows: ChartTooltipRow[] }) {
  return (
    <div className="rounded-md border border-zinc-200 bg-white px-3 py-2 text-xs shadow-overlay">
      <p className="mb-1 font-medium text-zinc-900">{title}</p>
      {rows.map((row) => (
        <p key={row.label} className="flex items-center justify-between gap-6 text-zinc-600">
          <span className="flex items-center gap-1.5">
            {row.swatch ? <span aria-hidden className="size-2 rounded-sm" style={{ background: row.swatch }} /> : null}
            {row.label}
          </span>
          <span className="font-medium text-zinc-900 tabular-nums">{row.value}</span>
        </p>
      ))}
    </div>
  );
}

export function ChartLegend({ items }: { items: { label: string; color: string }[] }) {
  return (
    <ul className="flex items-center gap-4 text-xs text-zinc-600">
      {items.map((item) => (
        <li key={item.label} className="flex items-center gap-1.5">
          <span aria-hidden className="size-2 rounded-sm" style={{ background: item.color }} />
          {item.label}
        </li>
      ))}
    </ul>
  );
}

interface HorizontalBarsProps {
  /** Names the figure for assistive technology. */
  label: string;
  rows: { label: string; value: number; display: string }[];
}

/** Ranked bars with the value printed beside each one. Suits a handful of named categories. */
export function HorizontalBars({ label, rows }: HorizontalBarsProps) {
  const max = Math.max(...rows.map((row) => row.value), 0);
  return (
    <ul aria-label={label} className="flex flex-col gap-2.5">
      {rows.map((row) => (
        <li key={row.label} className="grid grid-cols-[minmax(0,10rem)_1fr_auto] items-center gap-3 text-[13px]">
          <span className="truncate text-zinc-700">{row.label}</span>
          <span className="h-2 rounded-sm bg-zinc-100">
            <span
              className="block h-full rounded-sm bg-chart"
              style={{ width: max > 0 ? `${(row.value / max) * 100}%` : 0 }}
            />
          </span>
          <span className="w-16 text-right text-zinc-900 tabular-nums">{row.display}</span>
        </li>
      ))}
    </ul>
  );
}

export function ChartFrame({ children }: { children: ReactNode }) {
  return <div className="h-64 w-full text-xs">{children}</div>;
}
