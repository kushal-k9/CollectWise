import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { useSearchParams } from "react-router-dom";

import { DataTable, type Column } from "@/components/common/DataTable";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Toolbar } from "@/components/common/Toolbar";
import { Select, type SelectOption } from "@/components/ui/select";
import { useCurrentUser } from "@/hooks/useAuth";
import { usePagination } from "@/hooks/usePagination";
import { disputesService } from "@/services/disputes";
import { queryKeys } from "@/services/queryKeys";
import { usersService } from "@/services/users";
import type { Dispute, DisputeListQuery, DisputeStatus } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { DISPUTE_CATEGORY_LABELS, DISPUTE_STATUS_LABELS } from "@/utils/labels";

import { DisputeDrawer } from "./DisputeDrawer";

type StatusFilter = DisputeStatus | "all";
const ANYONE = "anyone";
const SELECTED_PARAM = "dispute";

const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: "all", label: "All statuses" },
  ...(Object.entries(DISPUTE_STATUS_LABELS) as [DisputeStatus, string][]).map(([value, label]) => ({ value, label })),
];

const COLUMNS: Column<Dispute>[] = [
  {
    id: "customer",
    header: "Customer",
    cell: (dispute) => <span className="font-medium text-zinc-900">{dispute.customer_name}</span>,
  },
  { id: "invoice", header: "Invoice", cell: (dispute) => dispute.invoice_number },
  {
    id: "amount",
    header: "Invoice amount",
    align: "right",
    cell: (dispute) => <Money amount={dispute.invoice_amount} currency={dispute.currency} />,
  },
  { id: "category", header: "Category", cell: (dispute) => DISPUTE_CATEGORY_LABELS[dispute.category] },
  { id: "status", header: "Status", cell: (dispute) => <StatusBadge type="dispute" status={dispute.status} /> },
  {
    id: "assignee",
    header: "Assigned to",
    cell: (dispute) => dispute.assigned_to_name ?? <span className="text-zinc-400">Unassigned</span>,
  },
  { id: "opened", header: "Opened", className: "whitespace-nowrap", cell: (dispute) => formatDateTime(dispute.created_at) },
];

export function DisputesPage() {
  const { user } = useCurrentUser();
  const { page, pageSize, setPage, resetPage } = usePagination();
  const [searchParams, setSearchParams] = useSearchParams();
  const [status, setStatus] = useState<StatusFilter>("all");
  const [assignee, setAssignee] = useState(ANYONE);
  const selectedId = searchParams.get(SELECTED_PARAM);

  // Roles that may not list the team still get themselves as an assignee option.
  const users = useQuery({ queryKey: queryKeys.users, queryFn: usersService.list, retry: false });
  const activeUsers = users.data?.filter((member) => member.is_active) ?? [];
  const assigneeOptions: SelectOption[] = [
    { value: ANYONE, label: "Anyone" },
    { value: user.id, label: "Assigned to me" },
    ...activeUsers
      .filter((member) => member.id !== user.id)
      .map((member) => ({ value: member.id, label: member.full_name })),
  ];

  const listQuery: DisputeListQuery = {
    status: status === "all" ? undefined : status,
    assigned_to: assignee === ANYONE ? undefined : assignee,
    page,
    page_size: pageSize,
  };
  const disputes = useQuery({
    queryKey: queryKeys.disputes.list(listQuery),
    queryFn: () => disputesService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  const select = (disputeId: string | null) =>
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (disputeId) next.set(SELECTED_PARAM, disputeId);
        else next.delete(SELECTED_PARAM);
        return next;
      },
      { replace: true },
    );

  const filtered = status !== "all" || assignee !== ANYONE;

  return (
    <>
      <PageHeader
        title="Disputes"
        description="Invoices customers have contested. Collection is paused until each one is resolved or rejected."
      />
      <Toolbar>
        <Select
          aria-label="Filter by status"
          className="w-44"
          value={status}
          options={STATUS_OPTIONS}
          onValueChange={(value) => {
            setStatus(value);
            resetPage();
          }}
        />
        <Select
          aria-label="Filter by assignee"
          className="w-48"
          value={assignee}
          options={assigneeOptions}
          onValueChange={(value) => {
            setAssignee(value);
            resetPage();
          }}
        />
      </Toolbar>
      <DataTable
        label="Disputes"
        columns={COLUMNS}
        rows={disputes.data?.items}
        rowKey={(dispute) => dispute.id}
        query={disputes}
        onRowClick={(dispute) => select(dispute.id)}
        pagination={{ page, pageSize, total: disputes.data?.total ?? 0, onPageChange: setPage }}
        empty={
          filtered
            ? { title: "No disputes match these filters" }
            : {
                title: "No disputes",
                description: "Disputes are opened when a customer contests an invoice on a call, or by staff from an invoice.",
              }
        }
      />
      <DisputeDrawer disputeId={selectedId} onClose={() => select(null)} assignees={activeUsers} />
    </>
  );
}
