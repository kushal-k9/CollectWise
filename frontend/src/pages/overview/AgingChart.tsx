import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame, ChartTooltip } from "@/components/common/charts";
import { AXIS_TICK, CHART_COLORS, CHART_MARGIN, tooltipDatum } from "@/components/common/chartTheme";
import { EmptyState } from "@/components/common/EmptyState";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/useAuth";
import { dashboardService } from "@/services/dashboard";
import { queryKeys } from "@/services/queryKeys";
import type { AgingBucket } from "@/types/api";
import { humanize } from "@/utils/labels";
import { amountForChart, formatMoney, formatMoneyCompact } from "@/utils/money";

interface AgingDatum extends AgingBucket {
  label: string;
  value: number;
}

/** "1-30" and "1_30" -> "1–30 days", "90+" and "90_plus" -> "90+ days", "current" -> "Not due". */
function bucketLabel(bucket: string): string {
  const range = /^(\d+)[-_](\d+)$/.exec(bucket);
  if (range) return `${range[1]}–${range[2]} days`;
  const open = /^(\d+)(\+|_plus)$/.exec(bucket);
  if (open) return `${open[1]}+ days`;
  if (bucket === "current") return "Not due";
  return humanize(bucket);
}

export function AgingChart({ currency }: { currency: string | undefined }) {
  const { organization } = useCurrentUser();
  const displayCurrency = currency ?? organization.default_currency;
  const aging = useQuery({ queryKey: queryKeys.dashboard.aging, queryFn: dashboardService.aging });

  return (
    <Card>
      <CardHeader title="Invoice aging" description="Outstanding balance by days past due" />
      <CardContent>
        <QueryBoundary query={aging} loading={<Skeleton className="h-64 w-full" />}>
          {(buckets) => {
            const data: AgingDatum[] = buckets.map((bucket) => ({
              ...bucket,
              label: bucketLabel(bucket.bucket),
              value: amountForChart(bucket.amount),
            }));
            if (data.every((datum) => datum.invoice_count === 0)) {
              return <EmptyState className="h-64 justify-center" title="No outstanding invoices" />;
            }
            return (
              <ChartFrame>
                <ResponsiveContainer>
                  <BarChart data={data} margin={CHART_MARGIN} accessibilityLayer>
                    <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
                    <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
                    <YAxis
                      width={56}
                      tick={AXIS_TICK}
                      axisLine={false}
                      tickLine={false}
                      tickFormatter={(value: number) => formatMoneyCompact(value, displayCurrency)}
                    />
                    <Tooltip
                      cursor={{ fill: CHART_COLORS.hover }}
                      isAnimationActive={false}
                      content={(props) => {
                        const datum = tooltipDatum<AgingDatum>(props);
                        if (!datum) return null;
                        return (
                          <ChartTooltip
                            title={datum.label}
                            rows={[
                              { label: "Outstanding", value: formatMoney(datum.amount, displayCurrency) },
                              { label: "Invoices", value: String(datum.invoice_count) },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="value"
                      fill={CHART_COLORS.primary}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={24}
                      isAnimationActive={false}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </ChartFrame>
            );
          }}
        </QueryBoundary>
      </CardContent>
    </Card>
  );
}
