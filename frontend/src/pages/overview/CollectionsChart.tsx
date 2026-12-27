import { useQuery } from "@tanstack/react-query";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame, ChartLegend, ChartTooltip } from "@/components/common/charts";
import { AXIS_TICK, CHART_COLORS, CHART_MARGIN, tooltipDatum } from "@/components/common/chartTheme";
import { EmptyState } from "@/components/common/EmptyState";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/useAuth";
import { dashboardService } from "@/services/dashboard";
import { queryKeys } from "@/services/queryKeys";
import type { CollectionPoint } from "@/types/api";
import { formatMonth } from "@/utils/dates";
import { amountForChart, formatMoney, formatMoneyCompact } from "@/utils/money";

const MONTHS = 6;

const SERIES = [
  { label: "Invoiced", color: CHART_COLORS.soft },
  { label: "Collected", color: CHART_COLORS.primary },
];

interface CollectionDatum extends CollectionPoint {
  label: string;
  invoicedValue: number;
  collectedValue: number;
}

export function CollectionsChart({ currency }: { currency: string | undefined }) {
  const { organization } = useCurrentUser();
  const displayCurrency = currency ?? organization.default_currency;
  const collections = useQuery({
    queryKey: queryKeys.dashboard.collections(MONTHS),
    queryFn: () => dashboardService.collections(MONTHS),
  });

  return (
    <Card>
      <CardHeader
        title="Collection performance"
        description={`Invoiced and collected, last ${MONTHS} months`}
        action={<ChartLegend items={SERIES} />}
      />
      <CardContent>
        <QueryBoundary query={collections} loading={<Skeleton className="h-64 w-full" />}>
          {(points) => {
            const data: CollectionDatum[] = points.map((point) => ({
              ...point,
              label: formatMonth(point.month),
              invoicedValue: amountForChart(point.invoiced),
              collectedValue: amountForChart(point.collected),
            }));
            if (data.every((datum) => datum.invoicedValue === 0 && datum.collectedValue === 0)) {
              return <EmptyState className="h-64 justify-center" title="No invoices or payments in this period" />;
            }
            return (
              <ChartFrame>
                <ResponsiveContainer>
                  <BarChart data={data} margin={CHART_MARGIN} barGap={2} accessibilityLayer>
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
                        const datum = tooltipDatum<CollectionDatum>(props);
                        if (!datum) return null;
                        return (
                          <ChartTooltip
                            title={datum.label}
                            rows={[
                              {
                                label: "Invoiced",
                                value: formatMoney(datum.invoiced, displayCurrency),
                                swatch: CHART_COLORS.soft,
                              },
                              {
                                label: "Collected",
                                value: formatMoney(datum.collected, displayCurrency),
                                swatch: CHART_COLORS.primary,
                              },
                            ]}
                          />
                        );
                      }}
                    />
                    <Bar
                      dataKey="invoicedValue"
                      name="Invoiced"
                      fill={CHART_COLORS.soft}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={20}
                      isAnimationActive={false}
                    />
                    <Bar
                      dataKey="collectedValue"
                      name="Collected"
                      fill={CHART_COLORS.primary}
                      radius={[3, 3, 0, 0]}
                      maxBarSize={20}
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
