import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";

import { DataTable, type Column } from "@/components/common/DataTable";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Toolbar } from "@/components/common/Toolbar";
import { Select, type SelectOption } from "@/components/ui/select";
import { usePagination } from "@/hooks/usePagination";
import { promisesService } from "@/services/promises";
import { queryKeys } from "@/services/queryKeys";
import type { PaymentPromise, PromiseListQuery, PromiseStatus } from "@/types/api";
import { formatDate } from "@/utils/dates";
import { PROMISE_STATUS_LABELS, RECORD_SOURCE_LABELS } from "@/utils/labels";

import { PromiseActionsMenu } from "./PromiseActionsMenu";

type StatusFilter = PromiseStatus | "all";

const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: "all", label: "All statuses" },
  ...(Object.entries(PROMISE_STATUS_LABELS) as [PromiseStatus, string][]).map(([value, label]) => ({ value, label })),
];

const COLUMNS: Column<PaymentPromise>[] = [
  {
    id: "customer",
    header: "Customer",
    cell: (promise) => (
      <Link to={`/customers/${promise.customer_id}`} className="font-medium text-zinc-900 hover:underline">
        {promise.customer_name}
      </Link>
    ),
  },
  { id: "invoice", header: "Invoice", cell: (promise) => promise.invoice_number },
  {
    id: "amount",
    header: "Promised amount",
    align: "right",
    cell: (promise) => <Money amount={promise.promised_amount} currency={promise.currency} />,
  },
  { id: "date", header: "Promised date", className: "whitespace-nowrap", cell: (promise) => formatDate(promise.promised_date) },
  { id: "status", header: "Promise", cell: (promise) => <StatusBadge type="promise" status={promise.status} /> },
  {
    id: "follow_up",
    header: "Follow-up",
    className: "whitespace-nowrap",
    cell: (promise) =>
      promise.follow_up_status ? (
        <span className="flex items-center gap-2">
          <StatusBadge type="followUp" status={promise.follow_up_status} />
          {promise.follow_up_date ? <span className="text-xs text-zinc-500">{formatDate(promise.follow_up_date)}</span> : null}
        </span>
      ) : (
        <span className="text-zinc-400">None</span>
      ),
  },
  { id: "source", header: "Recorded by", cell: (promise) => RECORD_SOURCE_LABELS[promise.source] },
  { id: "actions", header: "", align: "right", className: "w-10", cell: (promise) => <PromiseActionsMenu promise={promise} /> },
];

export function PromisesPage() {
  const navigate = useNavigate();
  const { page, pageSize, setPage, resetPage } = usePagination();
  const [status, setStatus] = useState<StatusFilter>("open");

  const listQuery: PromiseListQuery = { status: status === "all" ? undefined : status, page, page_size: pageSize };
  const promises = useQuery({
    queryKey: queryKeys.promises.list(listQuery),
    queryFn: () => promisesService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader
        title="Payment Promises"
        description="Dates customers have committed to pay by, and whether they kept them."
      />
      <Toolbar>
        <Select
          aria-label="Filter by promise status"
          className="w-44"
          value={status}
          options={STATUS_OPTIONS}
          onValueChange={(value) => {
            setStatus(value);
            resetPage();
          }}
        />
      </Toolbar>
      <DataTable
        label="Payment promises"
        columns={COLUMNS}
        rows={promises.data?.items}
        rowKey={(promise) => promise.id}
        query={promises}
        onRowClick={(promise) => navigate(`/invoices/${promise.invoice_id}`)}
        pagination={{ page, pageSize, total: promises.data?.total ?? 0, onPageChange: setPage }}
        empty={
          status === "all"
            ? {
                title: "No payment promises yet",
                description: "Promises are recorded during calls, or by staff from an invoice.",
              }
            : { title: `No ${PROMISE_STATUS_LABELS[status].toLowerCase()} promises` }
        }
      />
    </>
  );
}
