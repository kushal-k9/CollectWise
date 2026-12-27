import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { DataTable, type Column } from "@/components/common/DataTable";
import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { PageHeader } from "@/components/common/PageHeader";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Toolbar } from "@/components/common/Toolbar";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Select, type SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { usePagination } from "@/hooks/usePagination";
import { handoffsService } from "@/services/handoffs";
import { errorMessage } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import type { Handoff, HandoffAction, HandoffListQuery, HandoffStatus, HandoffUpdate } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { HANDOFF_CATEGORY_LABELS, HANDOFF_STATUS_LABELS } from "@/utils/labels";

type StatusFilter = HandoffStatus | "all";

const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  ...(Object.entries(HANDOFF_STATUS_LABELS) as [HandoffStatus, string][]).map(([value, label]) => ({ value, label })),
  { value: "all", label: "All statuses" },
];

const ACTION_MESSAGES: Record<HandoffAction, string> = {
  claim: "Handoff claimed",
  resolve: "Handoff resolved",
  reopen: "Handoff reopened",
};

function useHandoffAction(onDone?: () => void) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, body }: { id: string; body: HandoffUpdate }) => handoffsService.update(id, body),
    onSuccess: async (_, { body }) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.handoffs.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(ACTION_MESSAGES[body.action]);
      onDone?.();
    },
  });
}

export function HandoffsPage() {
  const { page, pageSize, setPage, resetPage } = usePagination();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [resolving, setResolving] = useState<Handoff | null>(null);

  const listQuery: HandoffListQuery = { status: status === "all" ? undefined : status, page, page_size: pageSize };
  const handoffs = useQuery({
    queryKey: queryKeys.handoffs.list(listQuery),
    queryFn: () => handoffsService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  const act = useHandoffAction();
  const run = (handoff: Handoff, action: HandoffAction) =>
    act.mutate({ id: handoff.id, body: { action } }, { onError: (error) => toast.error(errorMessage(error)) });

  const columns: Column<Handoff>[] = [
    {
      id: "customer",
      header: "Customer",
      cell: (handoff) => (
        <>
          <Link to={`/customers/${handoff.customer_id}`} className="font-medium text-zinc-900 hover:underline">
            {handoff.customer_name}
          </Link>
          <p className="text-xs text-zinc-500">
            {handoff.invoice_number ? `Invoice ${handoff.invoice_number}` : "No specific invoice"}
          </p>
        </>
      ),
    },
    { id: "category", header: "Category", className: "whitespace-nowrap", cell: (handoff) => HANDOFF_CATEGORY_LABELS[handoff.category] },
    {
      id: "reason",
      header: "Reason and summary",
      className: "min-w-72 max-w-md whitespace-normal",
      cell: (handoff) => (
        <>
          <p className="text-zinc-900">{handoff.reason}</p>
          {handoff.summary ? <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">{handoff.summary}</p> : null}
          {handoff.resolution_note ? (
            <p className="mt-0.5 text-xs leading-relaxed text-zinc-500">Resolution: {handoff.resolution_note}</p>
          ) : null}
        </>
      ),
    },
    {
      id: "status",
      header: "Status",
      className: "whitespace-nowrap",
      cell: (handoff) => (
        <>
          <StatusBadge type="handoff" status={handoff.status} />
          {handoff.claimed_by_name ? <p className="mt-0.5 text-xs text-zinc-500">{handoff.claimed_by_name}</p> : null}
        </>
      ),
    },
    { id: "created", header: "Requested", className: "whitespace-nowrap", cell: (handoff) => formatDateTime(handoff.created_at) },
    {
      id: "transcript",
      header: "Call",
      className: "whitespace-nowrap",
      cell: (handoff) => (
        <Link to={`/calls/${handoff.conversation_id}`} className="text-zinc-900 underline underline-offset-2">
          Transcript
        </Link>
      ),
    },
    {
      id: "actions",
      header: "",
      align: "right",
      className: "whitespace-nowrap",
      cell: (handoff) => (
        <div className="flex justify-end gap-1.5">
          {handoff.status === "open" ? (
            <Button size="sm" disabled={act.isPending} onClick={() => run(handoff, "claim")}>
              Claim
            </Button>
          ) : null}
          {handoff.status === "resolved" ? (
            <Button size="sm" variant="ghost" disabled={act.isPending} onClick={() => run(handoff, "reopen")}>
              Reopen
            </Button>
          ) : (
            <Button size="sm" variant={handoff.status === "claimed" ? "primary" : "secondary"} onClick={() => setResolving(handoff)}>
              Resolve
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Handoffs"
        description="Calls the voice agent passed to staff. Claim one to take it, then resolve it when the customer has been dealt with."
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
      </Toolbar>
      <DataTable
        label="Handoffs"
        columns={columns}
        rows={handoffs.data?.items}
        rowKey={(handoff) => handoff.id}
        query={handoffs}
        pagination={{ page, pageSize, total: handoffs.data?.total ?? 0, onPageChange: setPage }}
        empty={
          status === "open"
            ? { title: "No open handoffs", description: "Nothing is waiting for a person right now." }
            : { title: status === "all" ? "No handoffs yet" : `No ${HANDOFF_STATUS_LABELS[status].toLowerCase()} handoffs` }
        }
      />
      <ResolveHandoffDialog handoff={resolving} onClose={() => setResolving(null)} />
    </>
  );
}

function ResolveHandoffDialog({ handoff, onClose }: { handoff: Handoff | null; onClose: () => void }) {
  return (
    <Dialog open={handoff !== null} onOpenChange={(open) => !open && onClose()}>
      <DialogContent size="sm">{handoff ? <ResolveForm handoff={handoff} onDone={onClose} /> : null}</DialogContent>
    </Dialog>
  );
}

function ResolveForm({ handoff, onDone }: { handoff: Handoff; onDone: () => void }) {
  const [note, setNote] = useState("");
  const resolve = useHandoffAction(onDone);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    resolve.mutate({ id: handoff.id, body: { action: "resolve", resolution_note: note.trim() || undefined } });
  };

  return (
    <form onSubmit={submit}>
      <DialogHeader title="Resolve handoff" description={`${handoff.customer_name} · ${handoff.reason}`} />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={resolve.error} />
        <FormField label="Resolution note" htmlFor="handoff_note" optional hint="What was done for the customer.">
          <Textarea
            id="handoff_note"
            rows={4}
            maxLength={2000}
            value={note}
            onChange={(event) => setNote(event.target.value)}
          />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={resolve.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={resolve.isPending}>
          {resolve.isPending ? "Resolving…" : "Resolve handoff"}
        </Button>
      </DialogFooter>
    </form>
  );
}
