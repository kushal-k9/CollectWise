import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { DataTable, type Column } from "@/components/common/DataTable";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Toolbar } from "@/components/common/Toolbar";
import { Badge } from "@/components/ui/badge";
import { Select, type SelectOption } from "@/components/ui/select";
import { usePagination } from "@/hooks/usePagination";
import { conversationsService } from "@/services/conversations";
import { queryKeys } from "@/services/queryKeys";
import type { CallOutcome, Conversation, ConversationListQuery } from "@/types/api";
import { formatDateTime, formatDuration } from "@/utils/dates";
import { CALL_OUTCOME_LABELS } from "@/utils/labels";

type OutcomeFilter = CallOutcome | "all";

const OUTCOME_OPTIONS: SelectOption<OutcomeFilter>[] = [
  { value: "all", label: "All outcomes" },
  ...(Object.entries(CALL_OUTCOME_LABELS) as [CallOutcome, string][]).map(([value, label]) => ({ value, label })),
];

const COLUMNS: Column<Conversation>[] = [
  {
    id: "customer",
    header: "Customer",
    cell: (call) => <span className="font-medium text-zinc-900">{call.customer_name}</span>,
  },
  { id: "invoice", header: "Invoice", cell: (call) => call.invoice_number ?? <span className="text-zinc-400">—</span> },
  { id: "started", header: "Started", className: "whitespace-nowrap", cell: (call) => formatDateTime(call.started_at) },
  { id: "duration", header: "Duration", align: "right", cell: (call) => formatDuration(call.duration_seconds) },
  {
    id: "outcome",
    header: "Outcome",
    cell: (call) =>
      call.outcome ? (
        <StatusBadge type="outcome" status={call.outcome} />
      ) : (
        <StatusBadge type="conversation" status={call.status} />
      ),
  },
  {
    id: "verified",
    header: "Verified",
    cell: (call) => (call.identity_verified ? "Yes" : <span className="text-zinc-400">No</span>),
  },
  {
    id: "handoff",
    header: "Handoff",
    cell: (call) => (call.handoff_requested ? <Badge tone="warning">Requested</Badge> : <span className="text-zinc-400">—</span>),
  },
];

export function CallsPage() {
  const navigate = useNavigate();
  const { page, pageSize, setPage, resetPage } = usePagination();
  const [outcome, setOutcome] = useState<OutcomeFilter>("all");

  const listQuery: ConversationListQuery = { outcome: outcome === "all" ? undefined : outcome, page, page_size: pageSize };
  const calls = useQuery({
    queryKey: queryKeys.conversations.list(listQuery),
    queryFn: () => conversationsService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  return (
    <>
      <PageHeader title="Call History" description="Every call the voice agent has handled, with its transcript and outcome." />
      <Toolbar>
        <Select
          aria-label="Filter by outcome"
          className="w-52"
          value={outcome}
          options={OUTCOME_OPTIONS}
          onValueChange={(value) => {
            setOutcome(value);
            resetPage();
          }}
        />
      </Toolbar>
      <DataTable
        label="Calls"
        columns={COLUMNS}
        rows={calls.data?.items}
        rowKey={(call) => call.id}
        query={calls}
        onRowClick={(call) => navigate(`/calls/${call.id}`)}
        pagination={{ page, pageSize, total: calls.data?.total ?? 0, onPageChange: setPage }}
        empty={
          outcome === "all"
            ? { title: "No calls yet", description: "Start a call from the AI Voice Agent page." }
            : { title: "No calls with this outcome" }
        }
      />
    </>
  );
}
