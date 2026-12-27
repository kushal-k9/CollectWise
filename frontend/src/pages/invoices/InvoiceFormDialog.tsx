import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { CustomerPicker } from "@/components/common/CustomerPicker";
import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { useCurrentUser } from "@/hooks/useAuth";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Customer, Invoice } from "@/types/api";
import { todayISO } from "@/utils/dates";
import { applyFieldErrors } from "@/utils/forms";
import { currencyOptionsIncluding } from "@/utils/options";

import { INVOICE_FIELDS, invoiceSchema, type InvoiceValues } from "./invoiceSchema";

interface InvoiceFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing. */
  invoice?: Invoice;
  /** Fixes the customer when creating from a customer's page. */
  customer?: Customer;
}

const NEW_STATUS_OPTIONS: SelectOption<InvoiceValues["status"]>[] = [
  { value: "sent", label: "Sent to customer" },
  { value: "draft", label: "Draft" },
];

export function InvoiceFormDialog({ open, onOpenChange, invoice, customer }: InvoiceFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        <InvoiceForm invoice={invoice} customer={customer} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function InvoiceForm({ invoice, customer, onDone }: { invoice?: Invoice; customer?: Customer; onDone: () => void }) {
  const queryClient = useQueryClient();
  const { organization } = useCurrentUser();
  const isEdit = invoice !== undefined;
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(customer ?? null);

  const {
    register,
    control,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<InvoiceValues>({
    resolver: zodResolver(invoiceSchema),
    defaultValues: {
      customer_id: invoice?.customer_id ?? customer?.id ?? "",
      invoice_number: invoice?.invoice_number ?? "",
      amount: invoice?.amount ?? "",
      currency: invoice?.currency ?? organization.default_currency,
      issue_date: invoice?.issue_date ?? todayISO(),
      due_date: invoice?.due_date ?? "",
      po_number: invoice?.po_number ?? "",
      description: invoice?.description ?? "",
      status: invoice?.status === "draft" ? "draft" : "sent",
    },
  });

  const save = useMutation({
    mutationFn: (values: InvoiceValues) => {
      const { amount, issue_date, due_date, po_number, description } = values;
      return invoice
        ? invoicesService.update(invoice.id, { amount, issue_date, due_date, po_number, description })
        : invoicesService.create(values);
    },
    onSuccess: async (saved) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(isEdit ? `Invoice ${saved.invoice_number} updated` : `Invoice ${saved.invoice_number} created`);
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, INVOICE_FIELDS),
  });

  return (
    <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate className="flex min-h-0 flex-col">
      <DialogHeader
        title={isEdit ? `Edit invoice ${invoice.invoice_number}` : "New invoice"}
        description={isEdit ? "The balance changes only when a payment is recorded." : undefined}
      />
      <DialogBody className="grid gap-4 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <FormError error={save.error} />
        </div>
        <FormField label="Customer" htmlFor="customer_id" error={errors.customer_id?.message} className="sm:col-span-2">
          {isEdit ? (
            <Input id="customer_id" value={invoice.customer_name} disabled readOnly />
          ) : (
            <CustomerPicker
              id="customer_id"
              value={selectedCustomer}
              disabled={customer !== undefined}
              invalid={!!errors.customer_id}
              onChange={(next) => {
                setSelectedCustomer(next);
                setValue("customer_id", next.id, { shouldValidate: true, shouldDirty: true });
              }}
            />
          )}
        </FormField>
        <FormField label="Invoice number" htmlFor="invoice_number" error={errors.invoice_number?.message}>
          <Input
            id="invoice_number"
            disabled={isEdit}
            aria-invalid={!!errors.invoice_number}
            {...register("invoice_number")}
          />
        </FormField>
        <FormField label="PO number" htmlFor="po_number" optional error={errors.po_number?.message}>
          <Input id="po_number" {...register("po_number")} />
        </FormField>
        <FormField label="Amount" htmlFor="amount" error={errors.amount?.message}>
          <Input
            id="amount"
            inputMode="decimal"
            placeholder="0.00"
            className="text-right tabular-nums"
            aria-invalid={!!errors.amount}
            {...register("amount")}
          />
        </FormField>
        <FormField label="Currency" htmlFor="currency" error={errors.currency?.message}>
          <Controller
            control={control}
            name="currency"
            render={({ field }) => (
              <Select
                id="currency"
                value={field.value}
                onValueChange={field.onChange}
                options={currencyOptionsIncluding(field.value)}
                disabled={isEdit}
              />
            )}
          />
        </FormField>
        <FormField label="Issue date" htmlFor="issue_date" error={errors.issue_date?.message}>
          <Input id="issue_date" type="date" aria-invalid={!!errors.issue_date} {...register("issue_date")} />
        </FormField>
        <FormField label="Due date" htmlFor="due_date" error={errors.due_date?.message}>
          <Input id="due_date" type="date" aria-invalid={!!errors.due_date} {...register("due_date")} />
        </FormField>
        {isEdit ? null : (
          <FormField
            label="Status"
            htmlFor="status"
            error={errors.status?.message}
            hint="Drafts are not chased and can still be deleted."
            className="sm:col-span-2"
          >
            <Controller
              control={control}
              name="status"
              render={({ field }) => (
                <Select id="status" value={field.value} onValueChange={field.onChange} options={NEW_STATUS_OPTIONS} />
              )}
            />
          </FormField>
        )}
        <FormField
          label="Description"
          htmlFor="description"
          optional
          error={errors.description?.message}
          className="sm:col-span-2"
        >
          <Textarea id="description" rows={2} {...register("description")} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? "Saving…" : isEdit ? "Save changes" : "Create invoice"}
        </Button>
      </DialogFooter>
    </form>
  );
}
