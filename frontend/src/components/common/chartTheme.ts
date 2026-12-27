/** Shared Recharts styling so every chart has the same quiet axes and grid. */
export const CHART_COLORS = {
  primary: "var(--color-chart)",
  soft: "var(--color-chart-soft)",
  grid: "#e4e4e7",
  hover: "#f4f4f5",
} as const;

export const AXIS_TICK = { fontSize: 11, fill: "#71717a" } as const;

export const CHART_MARGIN = { top: 8, right: 8, bottom: 0, left: 0 } as const;

interface TooltipState {
  active?: boolean;
  payload?: ReadonlyArray<{ payload?: unknown }>;
}

/** The data row under the cursor, or null when the tooltip is hidden. */
export function tooltipDatum<T>({ active, payload }: TooltipState): T | null {
  if (!active) return null;
  return (payload?.[0]?.payload as T | undefined) ?? null;
}
