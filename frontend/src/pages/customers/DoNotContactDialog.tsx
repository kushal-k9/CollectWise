import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";

import { FormError } from "@/components/common/FormError";
import { FormField } from "@/components/common/FormField";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter, DialogHeader } from "@/components/ui/dialog";
import { Textarea } from "@/components/ui/textarea";
import { customersService } from "@/services/customers";
import { queryKeys } from "@/services/queryKeys";
import type { Customer } from "@/types/api";

interface DoNotContactDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  customer: Customer;
}

const REASON_MAX_LENGTH = 500;

/** Turning the flag on asks for a reason, because the next person to open this customer will want to know why. */
export function DoNotContactDialog({ open, onOpenChange, customer }: DoNotContactDialogProps) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState("");

  const mark = useMutation({
    mutationFn: () =>
      customersService.update(customer.id, { do_not_contact: true, do_not_contact_reason: reason.trim() || null }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
      toast.success(`${customer.company_name} marked as do not contact`);
      setReason("");
      onOpenChange(false);
    },
  });

  const submit = (event: FormEvent) => {
    event.preventDefault();
    mark.mutate();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sm">
        <form onSubmit={submit}>
          <DialogHeader
            title="Mark as do not contact"
            description={`No calls can be started for ${customer.company_name} until this is turned off.`}
          />
          <DialogBody className="flex flex-col gap-4">
            <FormError error={mark.error} />
            <FormField label="Reason" htmlFor="dnc_reason" optional>
              <Textarea
                id="dnc_reason"
                value={reason}
                maxLength={REASON_MAX_LENGTH}
                onChange={(event) => setReason(event.target.value)}
                placeholder="For example: asked to be contacted by email only"
              />
            </FormField>
          </DialogBody>
          <DialogFooter>
            <Button onClick={() => onOpenChange(false)} disabled={mark.isPending}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" disabled={mark.isPending}>
              Mark as do not contact
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
