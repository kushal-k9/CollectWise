import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Controller, useForm } from "react-hook-form";
import { toast } from "sonner";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { SwitchField } from "@/components/common/SwitchField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { customersService } from "@/services/customers";
import { queryKeys } from "@/services/queryKeys";
import type { Customer } from "@/types/api";
import { applyFieldErrors, blankToUndefined } from "@/utils/forms";

import { CUSTOMER_FIELDS, customerSchema, type CustomerValues } from "./customerSchema";

interface CustomerFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Present when editing; absent when creating. */
  customer?: Customer;
}

export function CustomerFormDialog({ open, onOpenChange, customer }: CustomerFormDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent>
        {/* Mounted with the dialog so each opening starts from the record's current values. */}
        <CustomerForm customer={customer} onDone={() => onOpenChange(false)} />
      </DialogContent>
    </Dialog>
  );
}

function CustomerForm({ customer, onDone }: { customer?: Customer; onDone: () => void }) {
  const queryClient = useQueryClient();
  const isEdit = customer !== undefined;

  const {
    register,
    control,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<CustomerValues>({
    resolver: zodResolver(customerSchema),
    defaultValues: {
      company_name: customer?.company_name ?? "",
      customer_number: customer?.customer_number ?? "",
      contact_person: customer?.contact_person ?? "",
      email: customer?.email ?? "",
      phone: customer?.phone ?? "",
      billing_address: customer?.billing_address ?? "",
      billing_postal_code: customer?.billing_postal_code ?? "",
      call_consent: customer?.call_consent ?? true,
      recording_consent: customer?.recording_consent ?? false,
    },
  });

  const save = useMutation({
    mutationFn: ({ customer_number, email, ...values }: CustomerValues) => {
      const body = { ...values, email: email === "" ? null : email };
      return customer
        ? customersService.update(customer.id, body)
        : customersService.create({ ...body, customer_number: blankToUndefined(customer_number) });
    },
    onSuccess: async (saved) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
      toast.success(isEdit ? `${saved.company_name} updated` : `${saved.company_name} added`);
      onDone();
    },
    onError: (error) => applyFieldErrors(error, setError, CUSTOMER_FIELDS),
  });

  return (
    <form onSubmit={handleSubmit((values) => save.mutate(values))} noValidate className="flex min-h-0 flex-col">
      <DialogHeader title={isEdit ? "Edit customer" : "New customer"} />
      <DialogBody className="flex flex-col gap-4">
        <FormError error={save.error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <FormField label="Company name" htmlFor="company_name" error={errors.company_name?.message}>
            <Input id="company_name" aria-invalid={!!errors.company_name} {...register("company_name")} />
          </FormField>
          <FormField
            label="Customer number"
            htmlFor="customer_number"
            optional={!isEdit}
            error={errors.customer_number?.message}
            hint={isEdit ? "Cannot be changed." : "Generated if left blank."}
          >
            <Input id="customer_number" disabled={isEdit} {...register("customer_number")} />
          </FormField>
          <FormField label="Contact person" htmlFor="contact_person" optional error={errors.contact_person?.message}>
            <Input id="contact_person" {...register("contact_person")} />
          </FormField>
          <FormField label="Phone" htmlFor="phone" optional error={errors.phone?.message}>
            <Input id="phone" type="tel" {...register("phone")} />
          </FormField>
          <FormField label="Email" htmlFor="email" optional error={errors.email?.message} className="sm:col-span-2">
            <Input id="email" type="email" aria-invalid={!!errors.email} {...register("email")} />
          </FormField>
          <FormField
            label="Billing address"
            htmlFor="billing_address"
            optional
            error={errors.billing_address?.message}
            className="sm:col-span-2"
          >
            <Textarea id="billing_address" rows={2} {...register("billing_address")} />
          </FormField>
          <FormField
            label="Billing postal code"
            htmlFor="billing_postal_code"
            optional
            error={errors.billing_postal_code?.message}
            hint="The voice agent can use this to verify the caller."
          >
            <Input id="billing_postal_code" {...register("billing_postal_code")} />
          </FormField>
        </div>
        <div className="flex flex-col gap-3 border-t border-zinc-200 pt-4">
          <Controller
            control={control}
            name="call_consent"
            render={({ field }) => (
              <SwitchField
                id="call_consent"
                label="Consent to be called"
                description="Calls cannot be started for customers without consent."
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
          <Controller
            control={control}
            name="recording_consent"
            render={({ field }) => (
              <SwitchField
                id="recording_consent"
                label="Consent to recording"
                description="Whether call transcripts may be stored for this customer."
                checked={field.value}
                onCheckedChange={field.onChange}
              />
            )}
          />
        </div>
      </DialogBody>
      <DialogFooter>
        <Button onClick={onDone} disabled={save.isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" disabled={save.isPending}>
          {save.isPending ? "Saving…" : isEdit ? "Save changes" : "Add customer"}
        </Button>
      </DialogFooter>
    </form>
  );
}
