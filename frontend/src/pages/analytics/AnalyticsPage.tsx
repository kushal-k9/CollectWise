import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { ChartFrame, ChartTooltip, HorizontalBars } from "@/components/common/charts";
import { AXIS_TICK, CHART_COLORS, CHART_MARGIN, tooltipDatum } from "@/components/common/chartTheme";
import { EmptyState } from "@/components/common/EmptyState";
import { ErrorState } from "@/components/common/ErrorState";
import { PageHeader } from "@/components/common/PageHeader";
import { StatTile } from "@/components/common/StatTile";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { analyticsService } from "@/services/analytics";
import { queryKeys } from "@/services/queryKeys";
import type { CallAnalytics, DailyCalls } from "@/types/api";
import { daysAgoISO, formatDate, formatDuration, formatLatency, formatShortDate, todayISO } from "@/utils/dates";
import { CALL_OUTCOME_LABELS, labelFor } from "@/utils/labels";

const PRESETS = [7, 30, 90] as const;

function formatPercent(rate: number | null): string {
  return rate == null ? "—" : `${(rate * 100).toFixed(1)}%`;
}

function tiles(data: CallAnalytics): { label: string; value: string; detail?: string }[] {
  return [
    { label: "Total calls", value: String(data.total_calls) },
    { label: "Completed calls", value: String(data.completed_calls) },
    { label: "Successful conversations", value: String(data.successful_conversations) },
    { label: "Payment promises recorded", value: String(data.payment_promises_recorded) },
    { label: "Disputes detected", value: String(data.disputes_detected) },
    { label: "Human handoffs", value: String(data.human_handoffs) },
    { label: "Average call duration", value: formatDuration(data.average_call_duration_seconds) },
    { label: "Average response latency", value: formatLatency(data.average_response_latency_ms), detail: "Customer stops speaking to reply" },
    { label: "Average speech-to-text", value: formatLatency(data.average_stt_latency_ms) },
    { label: "Average language model", value: formatLatency(data.average_llm_latency_ms) },
    { label: "Average tool time", value: formatLatency(data.average_tool_latency_ms) },
    { label: "Average voice synthesis", value: formatLatency(data.average_tts_latency_ms) },
    { label: "Tool executions", value: String(data.tool_executions) },
    { label: "Tool success rate", value: formatPercent(data.tool_success_rate) },
  ];
}

const TILE_COUNT = 14;

export function AnalyticsPage() {
  const [from, setFrom] = useState(() => daysAgoISO(29));
  const [to, setTo] = useState(todayISO);
  const rangeValid = from !== "" && to !== "" && from <= to;

  const analytics = useQuery({
    queryKey: queryKeys.analytics.calls(from, to),
    queryFn: () => analyticsService.calls(from, to),
    enabled: rangeValid,
    placeholderData: keepPreviousData,
  });
  const data = analytics.data;

  return (
    <>
      <PageHeader
        title="Analytics"
        description="How the voice agent's calls went, and how quickly it responded."
        actions={
          <>
            <div className="flex items-center gap-1">
              {PRESETS.map((days) => (
                <Button
                  key={days}
                  size="sm"
                  variant={from === daysAgoISO(days - 1) && to === todayISO() ? "secondary" : "ghost"}
                  onClick={() => {
                    setFrom(daysAgoISO(days - 1));
                    setTo(todayISO());
                  }}
                >
                  {days} days
                </Button>
              ))}
            </div>
            <div className="flex items-center gap-1.5">
              <Input
                type="date"
                aria-label="From date"
                className="w-36"
                value={from}
                max={to || undefined}
                onChange={(event) => setFrom(event.target.value)}
              />
              <span className="text-zinc-400">–</span>
              <Input
                type="date"
                aria-label="To date"
                className="w-36"
                value={to}
                min={from || undefined}
                onChange={(event) => setTo(event.target.value)}
              />
            </div>
          </>
        }
      />

      {!rangeValid ? (
        <EmptyState className="rounded-md border border-zinc-200" title="Choose a valid date range" description="The start date must be on or before the end date." />
      ) : analytics.error && !data ? (
        <div className="rounded-md border border-zinc-200">
          <ErrorState error={analytics.error} onRetry={() => void analytics.refetch()} />
        </div>
      ) : (
        <div className={analytics.isPlaceholderData ? "opacity-60" : undefined}>
          <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-7">
            {data
              ? tiles(data).map((tile) => <StatTile key={tile.label} {...tile} />)
              : Array.from({ length: TILE_COUNT }, (_, index) => <StatTile key={index} label=" " value={null} isLoading />)}
          </div>

          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="xl:col-span-2">
              <CardHeader title="Calls per day" description={`${formatDate(from)} to ${formatDate(to)}`} />
              <CardContent>
                {data ? <CallsPerDayChart days={data.calls_per_day} /> : <Skeleton className="h-64 w-full" />}
              </CardContent>
            </Card>

            <Card>
              <CardHeader title="Outcome distribution" description="How calls in this period ended" />
              <CardContent>
                {!data ? (
                  <Skeleton className="h-48 w-full" />
                ) : data.outcome_distribution.length === 0 ? (
                  <EmptyState title="No call outcomes in this period" />
                ) : (
                  <HorizontalBars
                    label="Calls by outcome"
                    rows={[...data.outcome_distribution]
                      .sort((a, b) => b.count - a.count)
                      .map((item) => ({
                        label: labelFor(CALL_OUTCOME_LABELS, item.outcome),
                        value: item.count,
                        display: String(item.count),
                      }))}
                  />
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader title="Latency by stage" description="Average time each stage adds to a reply" />
              <CardContent>
                {!data ? (
                  <Skeleton className="h-48 w-full" />
                ) : data.average_response_latency_ms == null ? (
                  <EmptyState title="No timings in this period" />
                ) : (
                  <HorizontalBars
                    label="Average latency by stage"
                    rows={[
                      { label: "Speech to text", ms: data.average_stt_latency_ms },
                      { label: "Language model", ms: data.average_llm_latency_ms },
                      { label: "Tools", ms: data.average_tool_latency_ms },
                      { label: "Voice synthesis", ms: data.average_tts_latency_ms },
                    ].map((stage) => ({ label: stage.label, value: stage.ms ?? 0, display: formatLatency(stage.ms) }))}
                  />
                )}
              </CardContent>
            </Card>
          </div>
        </div>
      )}
    </>
  );
}

interface DayDatum extends DailyCalls {
  label: string;
}

function CallsPerDayChart({ days }: { days: DailyCalls[] }) {
  if (days.every((day) => day.calls === 0)) {
    return <EmptyState className="h-64 justify-center" title="No calls in this period" />;
  }
  const data: DayDatum[] = days.map((day) => ({ ...day, label: formatShortDate(day.day) }));

  return (
    <ChartFrame>
      <ResponsiveContainer>
        <BarChart data={data} margin={CHART_MARGIN} accessibilityLayer>
          <CartesianGrid vertical={false} stroke={CHART_COLORS.grid} />
          <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} minTickGap={24} />
          <YAxis width={32} tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip
            cursor={{ fill: CHART_COLORS.hover }}
            isAnimationActive={false}
            content={(props) => {
              const datum = tooltipDatum<DayDatum>(props);
              if (!datum) return null;
              return <ChartTooltip title={formatDate(datum.day)} rows={[{ label: "Calls", value: String(datum.calls) }]} />;
            }}
          />
          <Bar dataKey="calls" fill={CHART_COLORS.primary} radius={[3, 3, 0, 0]} maxBarSize={24} isAnimationActive={false} />
        </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
