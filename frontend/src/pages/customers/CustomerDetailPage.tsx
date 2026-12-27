import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Pencil, Phone, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { toast } from "sonner";

import { DataTable, type Column } from "@/components/common/DataTable";
import { DetailList } from "@/components/common/DetailList";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { StatTile } from "@/components/common/StatTile";
import { StatusBadge } from "@/components/common/StatusBadge";
import { SwitchField } from "@/components/common/SwitchField";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/useAuth";
import { InvoiceFormDialog } from "@/pages/invoices/InvoiceFormDialog";
import { conversationsService } from "@/services/conversations";
import { customersService } from "@/services/customers";
import { errorMessage } from "@/services/http";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Conversation, ConversationListQuery, Customer, CustomerUpdate, Invoice, InvoiceListQuery } from "@/types/api";
import { formatDate, formatDateTime, formatDuration } from "@/utils/dates";

import { CustomerFormDialog } from "./CustomerFormDialog";
import { DoNotContactDialog } from "./DoNotContactDialog";

const RELATED_PAGE_SIZE = 10;

export function CustomerDetailPage() {
  const { customerId = "" } = useParams();
  const customer = useQuery({
    queryKey: queryKeys.customers.detail(customerId),
    queryFn: () => customersService.get(customerId),
  });

  return (
    <QueryBoundary
      query={customer}
      errorTitle="This customer could not be loaded"
      loading={
        <div aria-busy="true">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-6 h-40 w-full" />
        </div>
      }
    >
      {(data) => <CustomerDetail customer={data} />}
    </QueryBoundary>
  );
}

function callBlockedReason(customer: Customer): string | null {
  if (customer.do_not_contact) return "This customer is marked as do not contact.";
  if (!customer.call_consent) return "This customer has not consented to calls.";
  return null;
}

function CustomerDetail({ customer }: { customer: Customer }) {
  const { organization } = useCurrentUser();
  const currency = organization.default_currency;
  const [editing, setEditing] = useState(false);
  const [creatingInvoice, setCreatingInvoice] = useState(false);
  const blockedReason = callBlockedReason(customer);

  return (
    <>
      <PageHeader
        back={{ to: "/customers", label: "Customers" }}
        title={
          <>
            {customer.company_name}
            {customer.do_not_contact ? <Badge tone="muted">Do not contact</Badge> : null}
          </>
        }
        description={`Customer ${customer.customer_number} · added ${formatDateTime(customer.created_at)}`}
        actions={
          <>
            <Button onClick={() => setEditing(true)}>
              <Pencil />
              Edit
            </Button>
            {blockedReason ? (
              <Button variant="primary" disabled title={blockedReason}>
                <Phone />
                Start call
              </Button>
            ) : (
              <Button asChild variant="primary">
                <Link to={`/voice-agent?customer_id=${customer.id}`}>
                  <Phone />
                  Start call
                </Link>
              </Button>
            )}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile label="Outstanding" value={<Money amount={customer.outstanding_balance} currency={currency} />} />
        <StatTile label="Overdue" value={<Money amount={customer.overdue_balance} currency={currency} />} />
        <StatTile
          label="Overdue invoices"
          value={<span className="tabular-nums">{customer.overdue_invoice_count}</span>}
        />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Contact" />
            <CardContent>
              <DetailList
                items={[
                  { label: "Contact person", value: customer.contact_person },
                  { label: "Email", value: customer.email },
                  { label: "Phone", value: customer.phone },
                  {
                    label: "Billing address",
                    value: customer.billing_address ? (
                      <span className="whitespace-pre-line">{customer.billing_address}</span>
                    ) : null,
                  },
                  { label: "Postal code", value: customer.billing_postal_code },
                ]}
              />
            </CardContent>
          </Card>
          <ConsentCard customer={customer} />
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <CustomerInvoices customer={customer} onCreate={() => setCreatingInvoice(true)} />
          <CustomerCalls customerId={customer.id} />
        </div>
      </div>

      <CustomerFormDialog open={editing} onOpenChange={setEditing} customer={customer} />
      <InvoiceFormDialog open={creatingInvoice} onOpenChange={setCreatingInvoice} customer={customer} />
    </>
  );
}

function ConsentCard({ customer }: { customer: Customer }) {
  const queryClient = useQueryClient();
  const [confirmingDoNotContact, setConfirmingDoNotContact] = useState(false);

  const update = useMutation({
    mutationFn: (body: CustomerUpdate) => customersService.update(customer.id, body),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: queryKeys.customers.all }),
    onError: (error) => toast.error(errorMessage(error)),
  });

  return (
    <Card>
      <CardHeader title="Consent and contact preferences" />
      <CardContent className="flex flex-col gap-4">
        <SwitchField
          id="detail_call_consent"
          label="Consent to be called"
          description="Required before a call can be started."
          checked={customer.call_consent}
          disabled={update.isPending}
          onCheckedChange={(checked) => update.mutate({ call_consent: checked })}
        />
        <SwitchField
          id="detail_recording_consent"
          label="Consent to recording"
          description="Whether call transcripts may be stored."
          checked={customer.recording_consent}
          disabled={update.isPending}
          onCheckedChange={(checked) => update.mutate({ recording_consent: checked })}
        />
        <div className="border-t border-zinc-200 pt-4">
          <SwitchField
            id="detail_do_not_contact"
            label="Do not contact"
            description="Blocks all calls to this customer, whatever their consent."
            checked={customer.do_not_contact}
            disabled={update.isPending}
            onCheckedChange={(checked) =>
              checked
                ? setConfirmingDoNotContact(true)
                : update.mutate({ do_not_contact: false, do_not_contact_reason: null })
            }
          />
          {customer.do_not_contact ? (
            <p className="mt-3 rounded-md bg-zinc-50 px-3 py-2 text-xs text-zinc-600">
              {customer.do_not_contact_reason || "No reason recorded."}
              {customer.do_not_contact_at ? (
                <span className="mt-0.5 block text-zinc-500">Set {formatDateTime(customer.do_not_contact_at)}</span>
              ) : null}
            </p>
          ) : null}
        </div>
      </CardContent>
      <DoNotContactDialog open={confirmingDoNotContact} onOpenChange={setConfirmingDoNotContact} customer={customer} />
    </Card>
  );
}

const INVOICE_COLUMNS: Column<Invoice>[] = [
  { id: "number", header: "Invoice", cell: (invoice) => <span className="font-medium">{invoice.invoice_number}</span> },
  { id: "due", header: "Due", className: "whitespace-nowrap", cell: (invoice) => formatDate(invoice.due_date) },
  {
    id: "amount",
    header: "Amount",
    align: "right",
    cell: (invoice) => <Money amount={invoice.amount} currency={invoice.currency} />,
  },
  {
    id: "balance",
    header: "Balance",
    align: "right",
    cell: (invoice) => <Money amount={invoice.outstanding_balance} currency={invoice.currency} />,
  },
  { id: "status", header: "Status", cell: (invoice) => <StatusBadge type="invoice" status={invoice.status} /> },
];

function CustomerInvoices({ customer, onCreate }: { customer: Customer; onCreate: () => void }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const listQuery: InvoiceListQuery = { customer_id: customer.id, page, page_size: RELATED_PAGE_SIZE };
  const invoices = useQuery({
    queryKey: queryKeys.invoices.list(listQuery),
    queryFn: () => invoicesService.list(listQuery),
  });

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Invoices"
        action={
          <Button size="sm" onClick={onCreate}>
            <Plus />
            New invoice
          </Button>
        }
      />
      <DataTable
        embedded
        label={`Invoices for ${customer.company_name}`}
        columns={INVOICE_COLUMNS}
        rows={invoices.data?.items}
        rowKey={(invoice) => invoice.id}
        query={invoices}
        onRowClick={(invoice) => navigate(`/invoices/${invoice.id}`)}
        pagination={{ page, pageSize: RELATED_PAGE_SIZE, total: invoices.data?.total ?? 0, onPageChange: setPage }}
        empty={{ title: "No invoices for this customer" }}
      />
    </Card>
  );
}

const CALL_COLUMNS: Column<Conversation>[] = [
  { id: "started", header: "Started", className: "whitespace-nowrap", cell: (call) => formatDateTime(call.started_at) },
  { id: "invoice", header: "Invoice", cell: (call) => call.invoice_number ?? "—" },
  {
    id: "outcome",
    header: "Outcome",
    cell: (call) =>
      call.outcome ? (
        <StatusBadge type="outcome" status={call.outcome} />
      ) : (
        <StatusBadge type="conversation" status={call.status} />
      ),
  },
  { id: "duration", header: "Duration", align: "right", cell: (call) => formatDuration(call.duration_seconds) },
];

function CustomerCalls({ customerId }: { customerId: string }) {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const listQuery: ConversationListQuery = { customer_id: customerId, page, page_size: RELATED_PAGE_SIZE };
  const calls = useQuery({
    queryKey: queryKeys.conversations.list(listQuery),
    queryFn: () => conversationsService.list(listQuery),
  });

  return (
    <Card className="overflow-hidden">
      <CardHeader title="Calls" />
      <DataTable
        embedded
        label="Calls with this customer"
        columns={CALL_COLUMNS}
        rows={calls.data?.items}
        rowKey={(call) => call.id}
        query={calls}
        onRowClick={(call) => navigate(`/calls/${call.id}`)}
        pagination={{ page, pageSize: RELATED_PAGE_SIZE, total: calls.data?.total ?? 0, onPageChange: setPage }}
        empty={{ title: "No calls with this customer" }}
      />
    </Card>
  );
}
