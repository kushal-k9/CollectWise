import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useMemo } from "react";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Invoice, PaymentMethod } from "@/types/api";
import { todayISO } from "@/utils/dates";
import { applyFieldErrors } from "@/utils/forms";
import { PAYMENT_METHOD_LABELS } from "@/utils/labels";
import { formatMoney } from "@/utils/money";

import { PAYMENT_FIELDS, paymentSchema, type PaymentValues } from "./invoiceSchema";

interface RecordPaymentDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice;
}

const METHOD_OPTIONS = (Object.entries(PAYMENT_METHOD_LABELS) as [PaymentMethod, string][]).map(
  ([value, label]): SelectOption<PaymentMethod> => ({ value, label }),
);

export function RecordPaymentDialog({ open, onOpenChange, invoice }: RecordPaymentDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <PaymentForm invoice={invoice} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PaymentForm({ invoice, onDone }: { invoice: Invoice; onDone: () => void }) {
  const queryClient = useQueryClient();
  const schema = useMemo(() => paymentSchema(invoice.outstanding_balance), [invoice.outstanding_balance]);

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PaymentValues>({
    resolver: zodResolver(schema),
    defaultValues: {
      amount: invoice.outstanding_balance,
      received_date: todayISO(),
      method: "bank_transfer",
      reference: "",
    },
  });

  const record = useMutation({
    mutationFn: (values: PaymentValues) => invoicesService.recordPayment(invoice.id, values),
    onSuccess: async (payment) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.promises.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(`Payment of ${formatMoney(payment.amount, invoice.currency)} recorded`);
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, PAYMENT_FIELDS),
  });

  return (
    <form onSubmit={handleSubmit((values) => record.mutate(values))} noValidate>
      <DialogHeader
        title="Record payment"
        description={`Invoice ${invoice.invoice_number} · ${formatMoney(invoice.outstanding_balance, invoice.currency)} outstanding`}
      />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={record.error} />
        <FormField label={`Amount received (${invoice.currency})`} htmlFor="payment_amount" error={errors.amount?.message}>
          <Input
            id="payment_amount"
            inputMode="decimal"
            className="text-right tabular-nums"
            aria-invalid={!!errors.amount}
            {...register("amount")}
          />
        </FormField>
        <FormField label="Date received" htmlFor="received_date" error={errors.received_date?.message}>
          <Input
            id="received_date"
            type="date"
            max={todayISO()}
            aria-invalid={!!errors.received_date}
            {...register("received_date")}
          />
        </FormField>
        <FormField label="Method" htmlFor="payment_method" error={errors.method?.message}>
          <Controller
            control={control}
            name="method"
            render={({ field }) => (
              <Select id="payment_method" value={field.value} onValueChange={field.onChange} options={METHOD_OPTIONS} />
            )}
          />
        </FormField>
        <FormField
          label="Reference"
          htmlFor="payment_reference"
          optional
          error={errors.reference?.message}
          hint="Bank reference, cheque number or similar."
        >
          <Input id="payment_reference" {...register("reference")} />
        </FormField>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={record.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={record.isPending}>
          {record.isPending ? "Recording…" : "Record payment"}
        </Button>
      </DialogFooter>
    </form>
  );
}
