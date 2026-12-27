import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { DataTable, type Column } from "@/components/common/DataTable";
import { Money } from "@/components/common/Money";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { PromiseActionsMenu } from "@/pages/promises/PromiseActionsMenu";
import { disputesService } from "@/services/disputes";
import { followUpsService } from "@/services/followUps";
import { errorMessage } from "@/services/http";
import { promisesService } from "@/services/promises";
import { queryKeys } from "@/services/queryKeys";
import type {
  Dispute,
  DisputeListQuery,
  FollowUp,
  FollowUpListQuery,
  FollowUpStatus,
  Invoice,
  PaymentPromise,
  PromiseListQuery,
} from "@/types/api";
import { formatDate } from "@/utils/dates";
import { DISPUTE_CATEGORY_LABELS, RECORD_SOURCE_LABELS } from "@/utils/labels";

import { DisputeDialog, FollowUpDialog, PromiseDialog } from "./InvoiceRecordDialogs";

const PAGE_SIZE = 100;
const OPEN_FOR_COLLECTION: readonly Invoice["status"][] = ["sent", "overdue", "partially_paid", "disputed"];

type OpenDialog = "promise" | "dispute" | "follow-up" | null;

const PROMISE_COLUMNS: Column<PaymentPromise>[] = [
  { id: "date", header: "Promised for", className: "whitespace-nowrap", cell: (promise) => formatDate(promise.promised_date) },
  {
    id: "amount",
    header: "Amount",
    align: "right",
    cell: (promise) => <Money amount={promise.promised_amount} currency={promise.currency} />,
  },
  { id: "status", header: "Status", cell: (promise) => <StatusBadge type="promise" status={promise.status} /> },
  { id: "source", header: "Recorded by", cell: (promise) => RECORD_SOURCE_LABELS[promise.source] },
  { id: "actions", header: "", align: "right", className: "w-10", cell: (promise) => <PromiseActionsMenu promise={promise} /> },
];

const DISPUTE_COLUMNS: Column<Dispute>[] = [
  { id: "opened", header: "Opened", className: "whitespace-nowrap", cell: (dispute) => formatDate(dispute.created_at.slice(0, 10)) },
  { id: "category", header: "Category", cell: (dispute) => DISPUTE_CATEGORY_LABELS[dispute.category] },
  { id: "status", header: "Status", cell: (dispute) => <StatusBadge type="dispute" status={dispute.status} /> },
  { id: "assignee", header: "Assigned to", cell: (dispute) => dispute.assigned_to_name ?? "Unassigned" },
];

/** Promises, disputes and follow-ups recorded against one invoice. */
export function InvoiceCollections({ invoice }: { invoice: Invoice }) {
  const navigate = useNavigate();
  const [dialog, setDialog] = useState<OpenDialog>(null);
  const canAdd = OPEN_FOR_COLLECTION.includes(invoice.status);
  const forThisInvoice = <T extends { invoice_id: string }>(items: T[] | undefined) =>
    items?.filter((item) => item.invoice_id === invoice.id);

  // invoice_id narrows the result on the server where it is supported; filtering again
  // here keeps the lists correct if the parameter is ignored.
  const promiseQuery: PromiseListQuery = {
    customer_id: invoice.customer_id,
    invoice_id: invoice.id,
    page: 1,
    page_size: PAGE_SIZE,
  };
  const promises = useQuery({
    queryKey: queryKeys.promises.list(promiseQuery),
    queryFn: () => promisesService.list(promiseQuery),
  });

  const disputeQuery: DisputeListQuery = { invoice_id: invoice.id, page: 1, page_size: PAGE_SIZE };
  const disputes = useQuery({
    queryKey: queryKeys.disputes.list(disputeQuery),
    queryFn: () => disputesService.list(disputeQuery),
  });

  const followUpQuery: FollowUpListQuery = { invoice_id: invoice.id, page: 1, page_size: PAGE_SIZE };
  const followUps = useQuery({
    queryKey: queryKeys.followUps.list(followUpQuery),
    queryFn: () => followUpsService.list(followUpQuery),
  });

  const followUpColumns: Column<FollowUp>[] = [
    { id: "date", header: "Scheduled for", className: "whitespace-nowrap", cell: (followUp) => formatDate(followUp.scheduled_for) },
    { id: "reason", header: "Reason", cell: (followUp) => followUp.reason || "—" },
    { id: "status", header: "Status", cell: (followUp) => <StatusBadge type="followUp" status={followUp.status} /> },
    { id: "source", header: "Created by", cell: (followUp) => RECORD_SOURCE_LABELS[followUp.created_by] },
    { id: "actions", header: "", align: "right", cell: (followUp) => <FollowUpActions followUp={followUp} /> },
  ];

  const addButton = (label: string, target: Exclude<OpenDialog, null>) =>
    canAdd ? (
      <Button size="sm" onClick={() => setDialog(target)}>
        <Plus />
        {label}
      </Button>
    ) : null;

  return (
    <>
      <Card className="overflow-hidden">
        <CardHeader title="Payment promises" action={addButton("Record promise", "promise")} />
        <DataTable
          embedded
          label="Payment promises for this invoice"
          columns={PROMISE_COLUMNS}
          rows={forThisInvoice(promises.data?.items)}
          rowKey={(promise) => promise.id}
          query={promises}
          empty={{ title: "No payment promises" }}
        />
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Disputes" action={addButton("Open dispute", "dispute")} />
        <DataTable
          embedded
          label="Disputes for this invoice"
          columns={DISPUTE_COLUMNS}
          rows={forThisInvoice(disputes.data?.items)}
          rowKey={(dispute) => dispute.id}
          query={disputes}
          onRowClick={(dispute) => navigate(`/disputes?dispute=${dispute.id}`)}
          empty={{ title: "No disputes" }}
        />
      </Card>

      <Card className="overflow-hidden">
        <CardHeader title="Follow-ups" action={addButton("Schedule follow-up", "follow-up")} />
        <DataTable
          embedded
          label="Follow-ups for this invoice"
          columns={followUpColumns}
          rows={forThisInvoice(followUps.data?.items)}
          rowKey={(followUp) => followUp.id}
          query={followUps}
          empty={{ title: "No follow-ups scheduled" }}
        />
      </Card>

      <PromiseDialog open={dialog === "promise"} onOpenChange={(open) => !open && setDialog(null)} invoice={invoice} />
      <DisputeDialog open={dialog === "dispute"} onOpenChange={(open) => !open && setDialog(null)} invoice={invoice} />
      <FollowUpDialog open={dialog === "follow-up"} onOpenChange={(open) => !open && setDialog(null)} invoice={invoice} />
    </>
  );
}

function FollowUpActions({ followUp }: { followUp: FollowUp }) {
  const queryClient = useQueryClient();
  const setStatus = useMutation({
    mutationFn: (status: FollowUpStatus) => followUpsService.update(followUp.id, { status }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.followUps.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.promises.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]),
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (followUp.status !== "scheduled" && followUp.status !== "due") return null;

  return (
    <div className="flex justify-end gap-1">
      <Button size="sm" disabled={setStatus.isPending} onClick={() => setStatus.mutate("completed")}>
        Mark done
      </Button>
      <Button size="sm" variant="ghost" disabled={setStatus.isPending} onClick={() => setStatus.mutate("cancelled")}>
        Cancel
      </Button>
    </div>
  );
}
