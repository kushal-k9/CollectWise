import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ban, Ellipsis, Pencil, Send, Trash2 } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useCurrentUser } from "@/hooks/useAuth";
import { errorMessage } from "@/services/http";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Invoice, InvoiceStatus } from "@/types/api";

import { InvoiceFormDialog } from "./InvoiceFormDialog";

interface InvoiceActionsMenuProps {
  invoice: Invoice;
  /** Called after a draft is deleted, so a detail page can leave. */
  onDeleted?: () => void;
  size?: "sm" | "md";
}

type OpenDialog = "edit" | "cancel" | "delete" | null;

const EDITABLE: readonly InvoiceStatus[] = ["draft", "sent", "overdue", "partially_paid", "disputed"];
const CANCELLABLE: readonly InvoiceStatus[] = ["draft", "sent", "overdue", "disputed"];

export function InvoiceActionsMenu({ invoice, onDeleted, size = "sm" }: InvoiceActionsMenuProps) {
  const queryClient = useQueryClient();
  const { can } = useCurrentUser();
  const [dialog, setDialog] = useState<OpenDialog>(null);

  const refresh = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
    ]);

  const setStatus = useMutation({
    mutationFn: (status: InvoiceStatus) => invoicesService.update(invoice.id, { status }),
    onSuccess: async (updated) => {
      await refresh();
      toast.success(
        updated.status === "cancelled"
          ? `Invoice ${updated.invoice_number} cancelled`
          : `Invoice ${updated.invoice_number} marked as sent`,
      );
      setDialog(null);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const remove = useMutation({
    mutationFn: () => invoicesService.remove(invoice.id),
    onSuccess: async () => {
      setDialog(null);
      onDeleted?.();
      await refresh();
      toast.success(`Draft ${invoice.invoice_number} deleted`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const isDraft = invoice.status === "draft";
  const canEdit = EDITABLE.includes(invoice.status);
  const canCancel = can("cancel_invoice") && CANCELLABLE.includes(invoice.status);
  if (!canEdit && !canCancel) return null;

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant={size === "sm" ? "ghost" : "secondary"}
            size={size}
            className={size === "sm" ? "w-7 px-0" : "w-8 px-0"}
            aria-label={`Actions for invoice ${invoice.invoice_number}`}
          >
            <Ellipsis />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent>
          {canEdit ? (
            <DropdownMenuItem onSelect={() => setDialog("edit")}>
              <Pencil />
              Edit
            </DropdownMenuItem>
          ) : null}
          {isDraft ? (
            <DropdownMenuItem onSelect={() => setStatus.mutate("sent")}>
              <Send />
              Mark as sent
            </DropdownMenuItem>
          ) : null}
          {canCancel ? (
            <DropdownMenuItem destructive onSelect={() => setDialog("cancel")}>
              <Ban />
              Cancel invoice
            </DropdownMenuItem>
          ) : null}
          {isDraft ? (
            <DropdownMenuItem destructive onSelect={() => setDialog("delete")}>
              <Trash2 />
              Delete draft
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>

      <InvoiceFormDialog open={dialog === "edit"} onOpenChange={(open) => !open && setDialog(null)} invoice={invoice} />
      <ConfirmDialog
        open={dialog === "cancel"}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Cancel invoice ${invoice.invoice_number}`}
        description="The invoice stays on record but is no longer owed or chased. This cannot be undone here."
        confirmLabel="Cancel invoice"
        destructive
        isPending={setStatus.isPending}
        onConfirm={() => setStatus.mutate("cancelled")}
      />
      <ConfirmDialog
        open={dialog === "delete"}
        onOpenChange={(open) => !open && setDialog(null)}
        title={`Delete draft ${invoice.invoice_number}`}
        description="The draft is removed permanently."
        confirmLabel="Delete draft"
        destructive
        isPending={remove.isPending}
        onConfirm={() => remove.mutate()}
      />
    </>
  );
}
