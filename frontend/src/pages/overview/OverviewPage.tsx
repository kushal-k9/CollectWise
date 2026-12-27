import { useQuery } from "@tanstack/react-query";

import { ErrorState } from "@/components/common/ErrorState";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { StatTile } from "@/components/common/StatTile";
import { dashboardService } from "@/services/dashboard";
import { queryKeys } from "@/services/queryKeys";

import { AgingChart } from "./AgingChart";
import { CollectionsChart } from "./CollectionsChart";
import { RecentActivity } from "./RecentActivity";
import { RecentCalls } from "./RecentCalls";

function plural(count: number, singular: string, pluralForm = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function OverviewPage() {
  const summary = useQuery({ queryKey: queryKeys.dashboard.summary, queryFn: dashboardService.summary });
  const data = summary.data;
  const isLoading = summary.isPending;

  return (
    <>
      <PageHeader title="Overview" description="Receivables and collection activity across all customers." />

      {summary.error && !data ? (
        <div className="mb-4 rounded-md border border-zinc-200">
          <ErrorState error={summary.error} title="The summary could not be loaded" onRetry={() => void summary.refetch()} />
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3 xl:grid-cols-6">
          <StatTile
            label="Total outstanding"
            isLoading={isLoading}
            value={data ? <Money amount={data.total_outstanding} currency={data.currency} /> : null}
            detail={data ? plural(data.outstanding_invoice_count, "open invoice") : null}
          />
          <StatTile
            label="Overdue amount"
            isLoading={isLoading}
            value={data ? <Money amount={data.overdue_amount} currency={data.currency} /> : null}
            detail="Past the due date"
          />
          <StatTile
            label="Overdue invoices"
            isLoading={isLoading}
            value={<span className="tabular-nums">{data?.overdue_invoice_count}</span>}
            detail={data ? `of ${plural(data.outstanding_invoice_count, "open invoice")}` : null}
          />
          <StatTile
            label="Payments promised"
            isLoading={isLoading}
            value={data ? <Money amount={data.promised_amount} currency={data.currency} /> : null}
            detail={data ? plural(data.open_promise_count, "open promise") : null}
          />
          <StatTile
            label="Disputed invoices"
            isLoading={isLoading}
            value={<span className="tabular-nums">{data?.open_dispute_count}</span>}
            detail="Open or under review"
          />
          <StatTile
            label="Follow-ups scheduled"
            isLoading={isLoading}
            value={<span className="tabular-nums">{data?.scheduled_follow_up_count}</span>}
            detail={data ? `${plural(data.open_handoff_count, "open handoff")}` : null}
          />
        </div>
      )}

      {data && data.other_currency_invoice_count > 0 ? (
        <p className="mb-4 text-xs text-zinc-500">
          Totals are in {data.currency}. {plural(data.other_currency_invoice_count, "invoice")} in other currencies{" "}
          {data.other_currency_invoice_count === 1 ? "is" : "are"} not included.
        </p>
      ) : null}

      <div className="grid gap-4 xl:grid-cols-2">
        <AgingChart currency={data?.currency} />
        <CollectionsChart currency={data?.currency} />
        <RecentCalls />
        <RecentActivity />
      </div>
    </>
  );
}
