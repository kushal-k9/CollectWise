import { Phone } from "lucide-react";
import type { UseQueryResult } from "@tanstack/react-query";

import { CustomerPicker } from "@/components/common/CustomerPicker";
import { ErrorState } from "@/components/common/ErrorState";
import { FormError } from "@/components/common/FormError";
import { Money } from "@/components/common/Money";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Select, type SelectOption } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import type { Customer, Invoice, Page } from "@/types/api";
import { formatDate } from "@/utils/dates";

export const ANY_INVOICE = "any";

interface CallSetupPanelProps {
  customer: Customer | null;
  onCustomerChange: (customer: Customer) => void;
  invoiceId: string;
  onInvoiceChange: (invoiceId: string) => void;
  overdueInvoices: UseQueryResult<Page<Invoice>>;
  /** Selection is frozen while a call is in progress. */
  locked: boolean;
  onStart: () => void;
  isStarting: boolean;
  startError: unknown;
}

function blockedReason(customer: Customer): string | null {
  if (customer.do_not_contact) return "This customer is marked as do not contact.";
  if (!customer.call_consent) return "This customer has not consented to calls.";
  return null;
}

export function CallSetupPanel({
  customer,
  onCustomerChange,
  invoiceId,
  onInvoiceChange,
  overdueInvoices,
  locked,
  onStart,
  isStarting,
  startError,
}: CallSetupPanelProps) {
  const invoices = overdueInvoices.data?.items ?? [];
  const invoiceOptions: SelectOption[] = [
    { value: ANY_INVOICE, label: "All overdue invoices" },
    ...invoices.map((invoice) => ({ value: invoice.id, label: invoice.invoice_number })),
  ];
  const blocked = customer ? blockedReason(customer) : null;

  return (
    <div className="flex flex-col gap-4 p-4">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="call_customer">Customer</Label>
        <CustomerPicker id="call_customer" value={customer} onChange={onCustomerChange} disabled={locked} />
      </div>

      {customer ? (
        <>
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="call_invoice">Invoice to discuss</Label>
            <Select
              id="call_invoice"
              value={invoiceOptions.some((option) => option.value === invoiceId) ? invoiceId : ANY_INVOICE}
              onValueChange={onInvoiceChange}
              options={invoiceOptions}
              disabled={locked || invoices.length === 0}
            />
          </div>

          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 border-t border-zinc-200 pt-4 text-[13px]">
            <dt className="text-zinc-500">Contact</dt>
            <dd className="truncate text-zinc-900">{customer.contact_person || "—"}</dd>
            <dt className="text-zinc-500">Phone</dt>
            <dd className="truncate text-zinc-900">{customer.phone || "—"}</dd>
            <dt className="text-zinc-500">Recording</dt>
            <dd className="text-zinc-900">{customer.recording_consent ? "Consented" : "No consent"}</dd>
          </dl>

          <div className="border-t border-zinc-200 pt-4">
            <h3 className="text-xs font-medium text-zinc-500">Overdue invoices</h3>
            {overdueInvoices.isPending ? (
              <Skeleton className="mt-2 h-16 w-full" />
            ) : overdueInvoices.error && !overdueInvoices.data ? (
              <ErrorState
                className="px-0 py-4"
                error={overdueInvoices.error}
                onRetry={() => void overdueInvoices.refetch()}
              />
            ) : invoices.length === 0 ? (
              <p className="mt-2 text-[13px] text-zinc-600">No overdue invoices.</p>
            ) : (
              <ul className="mt-2 divide-y divide-zinc-100">
                {invoices.map((invoice) => (
                  <li key={invoice.id} className="flex items-start justify-between gap-3 py-2 text-[13px]">
                    <div className="min-w-0">
                      <p className="font-medium text-zinc-900">{invoice.invoice_number}</p>
                      <p className="text-xs text-zinc-500">
                        Due {formatDate(invoice.due_date)} ·{" "}
                        <span className="text-amber-700 tabular-nums">{invoice.days_overdue}d overdue</span>
                      </p>
                    </div>
                    <Money amount={invoice.outstanding_balance} currency={invoice.currency} className="text-zinc-900" />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      ) : (
        <p className="text-[13px] text-zinc-500">Choose the customer to call. Their overdue invoices will be shown here.</p>
      )}

      {locked ? null : (
        <div className="flex flex-col gap-2 border-t border-zinc-200 pt-4">
          <FormError error={startError} />
          <Button variant="primary" disabled={!customer || blocked !== null || isStarting} onClick={onStart}>
            <Phone />
            {isStarting ? "Starting…" : "Start call"}
          </Button>
          {blocked ? <p className="text-xs text-zinc-600">{blocked}</p> : null}
        </div>
      )}
    </div>
  );
}
