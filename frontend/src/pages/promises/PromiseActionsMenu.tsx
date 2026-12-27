import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Ellipsis } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { errorMessage } from "@/services/http";
import { promisesService } from "@/services/promises";
import { queryKeys } from "@/services/queryKeys";
import type { PaymentPromise, PromiseStatus } from "@/types/api";
import { PROMISE_STATUS_LABELS } from "@/utils/labels";

/** Only an open promise can be closed out; the others are final. */
export function PromiseActionsMenu({ promise }: { promise: PaymentPromise }) {
  const queryClient = useQueryClient();

  const setStatus = useMutation({
    mutationFn: (status: PromiseStatus) => promisesService.update(promise.id, { status }),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.promises.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.invoices.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.followUps.all }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard.all }),
      ]);
      toast.success(`Promise marked as ${PROMISE_STATUS_LABELS[updated.status].toLowerCase()}`);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  if (promise.status !== "open") return null;

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="w-7 px-0"
          disabled={setStatus.isPending}
          aria-label={`Actions for the promise on invoice ${promise.invoice_number}`}
        >
          <Ellipsis />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuItem onSelect={() => setStatus.mutate("kept")}>Mark as kept</DropdownMenuItem>
        <DropdownMenuItem onSelect={() => setStatus.mutate("broken")}>Mark as broken</DropdownMenuItem>
        <DropdownMenuItem destructive onSelect={() => setStatus.mutate("cancelled")}>
          Cancel promise
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
