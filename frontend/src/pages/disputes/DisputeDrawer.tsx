import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";

import { DetailList } from "@/components/common/DetailList";
import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Money } from "@/components/common/Money";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Select, type SelectOption } from "@/components/ui/select";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/useAuth";
import { disputesService } from "@/services/disputes";
import { queryKeys } from "@/services/queryKeys";
import type { Dispute, DisputeStatus, DisputeUpdate, User } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { DISPUTE_CATEGORY_LABELS, DISPUTE_STATUS_LABELS, RECORD_SOURCE_LABELS } from "@/utils/labels";

interface DisputeDrawerProps {
  disputeId: string | null;
  onClose: () => void;
  /** Active team members, or an empty list if this user may not list the team. */
  assignees: User[];
}

const NOTE_MAX_LENGTH = 2000;

export function DisputeDrawer({ disputeId, onClose, assignees }: DisputeDrawerProps) {
  const dispute = useQuery({
    queryKey: queryKeys.disputes.detail(disputeId ?? ""),
    queryFn: () => disputesService.get(disputeId ?? ""),
    enabled: disputeId !== null,
  });

  return (
    <Sheet open={disputeId !== null} onOpenChange={(open) => !open && onClose()}>
      <SheetContent
        title="Dispute"
        header={dispute.data ? `Dispute on invoice ${dispute.data.invoice_number}` : undefined}
        className="max-w-lg"
      >
        <QueryBoundary
          query={dispute}
          errorTitle="This dispute could not be loaded"
          loading={
            <div className="flex flex-col gap-3 p-5" aria-busy="true">
              <Skeleton className="h-4 w-40" />
              <Skeleton className="h-32 w-full" />
            </div>
          }
        >
          {(data) => <DisputeDetail key={`${data.id}-${data.status}`} dispute={data} assignees={assignees} />}
        </QueryBoundary>
      </SheetContent>
    </Sheet>
  );
}

function DisputeDetail({ dispute, assignees }: { dispute: Dispute; assignees: User[] }) {
  const queryClient = useQueryClient();
  const { user, can } = useCurrentUser();
  const [note, setNote] = useState(dispute.resolution_note ?? "");

  const update = useMutation({
    mutationFn: (body: DisputeUpdate) => disputesService.update(dispute.id, body),
    onSuccess: async (updated, body) => {
      queryClient.setQueryData(queryKeys.disputes.detail(updated.id), updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.disputes.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(
        body.status
          ? `Dispute marked as ${DISPUTE_STATUS_LABELS[updated.status].toLowerCase()}`
          : `Assigned to ${updated.assigned_to_name ?? "a team member"}`,
      );
    },
  });

  const closed = dispute.status === "resolved" || dispute.status === "rejected";
  const canDecide = can("resolve_dispute") && !closed;
  const trimmedNote = note.trim();

  const assigneeOptions: SelectOption[] = assignees.map((member) => ({
    value: member.id,
    label: member.id === user.id ? `${member.full_name} (you)` : member.full_name,
  }));
  // Keeps the current assignee visible when the team list is unavailable or they were deactivated.
  if (dispute.assigned_to_user_id && !assigneeOptions.some((option) => option.value === dispute.assigned_to_user_id)) {
    assigneeOptions.unshift({ value: dispute.assigned_to_user_id, label: dispute.assigned_to_name ?? "Unknown user" });
  }

  const decide = (status: DisputeStatus) => update.mutate({ status, resolution_note: trimmedNote });

  return (
    <div className="flex flex-col gap-5 p-5">
      <div className="flex items-center gap-2">
        <StatusBadge type="dispute" status={dispute.status} />
        <span className="text-[13px] text-zinc-600">{DISPUTE_CATEGORY_LABELS[dispute.category]}</span>
      </div>

      <DetailList
        items={[
          {
            label: "Customer",
            value: (
              <Link to={`/customers/${dispute.customer_id}`} className="underline underline-offset-2">
                {dispute.customer_name}
              </Link>
            ),
          },
          {
            label: "Invoice",
            value: (
              <Link to={`/invoices/${dispute.invoice_id}`} className="underline underline-offset-2">
                {dispute.invoice_number}
              </Link>
            ),
          },
          { label: "Invoice amount", value: <Money amount={dispute.invoice_amount} currency={dispute.currency} /> },
          { label: "Raised by", value: RECORD_SOURCE_LABELS[dispute.source] },
          { label: "Opened", value: formatDateTime(dispute.created_at) },
          {
            label: "Call",
            value: dispute.conversation_id ? (
              <Link to={`/calls/${dispute.conversation_id}`} className="underline underline-offset-2">
                Open call transcript
              </Link>
            ) : (
              "Not raised on a call"
            ),
          },
          ...(dispute.resolved_at ? [{ label: "Closed", value: formatDateTime(dispute.resolved_at) }] : []),
        ]}
      />

      <div>
        <h3 className="text-xs font-medium text-zinc-500">What the customer disputes</h3>
        <p className="mt-1.5 text-[13px] leading-relaxed whitespace-pre-line text-zinc-900">{dispute.description}</p>
      </div>

      <div className="flex flex-col gap-4 border-t border-zinc-200 pt-5">
        <FormError error={update.error} />

        <FormField label="Assigned to" htmlFor="dispute_assignee">
          {can("assign_work") ? (
            <Select
              id="dispute_assignee"
              value={dispute.assigned_to_user_id ?? undefined}
              placeholder="Unassigned"
              options={assigneeOptions}
              disabled={closed || update.isPending}
              onValueChange={(userId) => update.mutate({ assigned_to_user_id: userId })}
            />
          ) : (
            <div id="dispute_assignee" className="flex items-center justify-between gap-3 text-[13px] text-zinc-900">
              {dispute.assigned_to_name ?? "Unassigned"}
              {!closed && dispute.assigned_to_user_id !== user.id ? (
                <Button
                  size="sm"
                  disabled={update.isPending}
                  onClick={() => update.mutate({ assigned_to_user_id: user.id })}
                >
                  Assign to me
                </Button>
              ) : null}
            </div>
          )}
        </FormField>

        <FormField
          label="Resolution note"
          htmlFor="dispute_note"
          hint={canDecide ? "Required to resolve or reject. The customer does not see this." : undefined}
        >
          <Textarea
            id="dispute_note"
            rows={4}
            value={note}
            maxLength={NOTE_MAX_LENGTH}
            readOnly={!canDecide}
            onChange={(event) => setNote(event.target.value)}
            placeholder={canDecide ? "What was found and what was decided" : "No note recorded"}
          />
        </FormField>

        {closed ? null : (
          <div className="flex flex-wrap items-center gap-2">
            {dispute.status === "open" ? (
              <Button disabled={update.isPending} onClick={() => update.mutate({ status: "under_review" })}>
                Move to under review
              </Button>
            ) : null}
            {canDecide ? (
              <>
                <Button variant="primary" disabled={update.isPending || !trimmedNote} onClick={() => decide("resolved")}>
                  Resolve
                </Button>
                <Button variant="danger" disabled={update.isPending || !trimmedNote} onClick={() => decide("rejected")}>
                  Reject
                </Button>
              </>
            ) : (
              <p className="text-xs text-zinc-500">A finance manager or admin resolves or rejects disputes.</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
