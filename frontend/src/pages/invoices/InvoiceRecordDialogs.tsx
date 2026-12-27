import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Select, type SelectOption } from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { disputesService } from "@/services/disputes";
import { followUpsService } from "@/services/followUps";
import { promisesService } from "@/services/promises";
import { queryKeys } from "@/services/queryKeys";
import type { DisputeCategory, Invoice } from "@/types/api";
import { todayISO } from "@/utils/dates";
import { applyFieldErrors } from "@/utils/forms";
import { DISPUTE_CATEGORY_LABELS } from "@/utils/labels";
import { formatMoney } from "@/utils/money";

import {
  disputeSchema,
  followUpSchema,
  promiseSchema,
  type DisputeValues,
  type FollowUpValues,
  type PromiseValues,
} from "./recordSchemas";

interface RecordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  invoice: Invoice;
}

interface RecordFormProps {
  invoice: Invoice;
  onDone: () => void;
}

/** Records on an invoice change its collection status and the dashboard counts. */
function useRefreshCollections() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.promises.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.disputes.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.followUps.all }),
      queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
    ]);
}

function FormActions({ onCancel, isPending, label }: { onCancel: () => void; isPending: boolean; label: string }) {
  return (
    <DialogFooter>
      <Button onClick={onCancel} disabled={isPending}>
        Cancel
      </Button>
      <Button type="submit" variant="primary" disabled={isPending}>
        {isPending ? "Saving…" : label}
      </Button>
    </DialogFooter>
  );
}

export function PromiseDialog({ open, onOpenChange, invoice }: RecordDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <PromiseForm invoice={invoice} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function PromiseForm({ invoice, onDone }: RecordFormProps) {
  const refresh = useRefreshCollections();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<PromiseValues>({
    resolver: zodResolver(promiseSchema),
    defaultValues: { promised_date: "", promised_amount: "" },
  });

  const create = useMutation({
    mutationFn: (values: PromiseValues) =>
      promisesService.create({
        invoice_id: invoice.id,
        promised_date: values.promised_date,
        promised_amount: values.promised_amount === "" ? null : values.promised_amount,
      }),
    onSuccess: async () => {
      await refresh();
      toast.success("Payment promise recorded");
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, ["promised_date", "promised_amount"]),
  });

  return (
    <form onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
      <DialogHeader title="Record payment promise" description={`Invoice ${invoice.invoice_number}`} />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={create.error} />
        <FormField label="Promised date" htmlFor="promised_date" error={errors.promised_date?.message}>
          <Input
            id="promised_date"
            type="date"
            min={todayISO()}
            aria-invalid={!!errors.promised_date}
            {...register("promised_date")}
          />
        </FormField>
        <FormField
          label={`Promised amount (${invoice.currency})`}
          htmlFor="promised_amount"
          optional
          error={errors.promised_amount?.message}
          hint={`Leave blank for the full balance of ${formatMoney(invoice.outstanding_balance, invoice.currency)}.`}
        >
          <Input
            id="promised_amount"
            inputMode="decimal"
            className="text-right tabular-nums"
            aria-invalid={!!errors.promised_amount}
            {...register("promised_amount")}
          />
        </FormField>
      </DialogBody>
      <FormActions onCancel={onDone} isPending={create.isPending} label="Record promise" />
    </form>
  );
}

const CATEGORY_OPTIONS = (Object.entries(DISPUTE_CATEGORY_LABELS) as [DisputeCategory, string][]).map(
  ([value, label]): SelectOption<DisputeCategory> => ({ value, label }),
);

export function DisputeDialog({ open, onOpenChange, invoice }: RecordDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <DisputeForm invoice={invoice} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function DisputeForm({ invoice, onDone }: RecordFormProps) {
  const refresh = useRefreshCollections();
  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<DisputeValues>({
    resolver: zodResolver(disputeSchema),
    defaultValues: { category: "incorrect_amount", description: "" },
  });

  const create = useMutation({
    mutationFn: (values: DisputeValues) => disputesService.create({ invoice_id: invoice.id, ...values }),
    onSuccess: async () => {
      await refresh();
      toast.success("Dispute opened");
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, ["category", "description"]),
  });

  return (
    <form onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
      <DialogHeader
        title="Open dispute"
        description={`Invoice ${invoice.invoice_number}. Collection pauses while a dispute is open.`}
      />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={create.error} />
        <FormField label="Category" htmlFor="dispute_category" error={errors.category?.message}>
          <Controller
            control={control}
            name="category"
            render={({ field }) => (
              <Select id="dispute_category" value={field.value} onValueChange={field.onChange} options={CATEGORY_OPTIONS} />
            )}
          />
        </FormField>
        <FormField label="What the customer disputes" htmlFor="dispute_description" error={errors.description?.message}>
          <Textarea
            id="dispute_description"
            rows={4}
            aria-invalid={!!errors.description}
            {...register("description")}
          />
        </FormField>
      </DialogBody>
      <FormActions onCancel={onDone} isPending={create.isPending} label="Open dispute" />
    </form>
  );
}

export function FollowUpDialog({ open, onOpenChange, invoice }: RecordDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <FollowUpForm invoice={invoice} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function FollowUpForm({ invoice, onDone }: RecordFormProps) {
  const refresh = useRefreshCollections();
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<FollowUpValues>({
    resolver: zodResolver(followUpSchema),
    defaultValues: { scheduled_for: "", reason: "" },
  });

  const create = useMutation({
    mutationFn: (values: FollowUpValues) => followUpsService.create({ invoice_id: invoice.id, ...values }),
    onSuccess: async () => {
      await refresh();
      toast.success("Follow-up scheduled");
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, ["scheduled_for", "reason"]),
  });

  return (
    <form onSubmit={handleSubmit((values) => create.mutate(values))} noValidate>
      <DialogHeader title="Schedule follow-up" description={`Invoice ${invoice.invoice_number}`} />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={create.error} />
        <FormField label="Follow up on" htmlFor="scheduled_for" error={errors.scheduled_for?.message}>
          <Input
            id="scheduled_for"
            type="date"
            min={todayISO()}
            aria-invalid={!!errors.scheduled_for}
            {...register("scheduled_for")}
          />
        </FormField>
        <FormField label="Reason" htmlFor="follow_up_reason" optional error={errors.reason?.message}>
          <Textarea id="follow_up_reason" rows={2} {...register("reason")} />
        </FormField>
      </DialogBody>
      <FormActions onCancel={onDone} isPending={create.isPending} label="Schedule follow-up" />
    </form>
  );
}
