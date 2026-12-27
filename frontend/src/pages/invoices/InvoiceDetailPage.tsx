import { useQuery } from "@tanstack/react-query";
import { Phone } from "lucide-react";
import { useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";

import { DataTable, type Column } from "@/components/common/DataTable";
import { DetailList } from "@/components/common/DetailList";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { StatTile } from "@/components/common/StatTile";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { useCurrentUser } from "@/hooks/useAuth";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Invoice, InvoiceStatus, Payment } from "@/types/api";
import { formatDate, formatDateTime } from "@/utils/dates";
import { PAYMENT_METHOD_LABELS } from "@/utils/labels";
import { isPositiveAmount } from "@/utils/money";

import { InvoiceActionsMenu } from "./InvoiceActionsMenu";
import { InvoiceCollections } from "./InvoiceCollections";
import { RecordPaymentDialog } from "./RecordPaymentDialog";

const PAYABLE: readonly InvoiceStatus[] = ["sent", "overdue", "partially_paid", "disputed"];
const CALLABLE: readonly InvoiceStatus[] = ["sent", "overdue", "partially_paid"];

export function InvoiceDetailPage() {
  const { invoiceId = "" } = useParams();
  const invoice = useQuery({
    queryKey: queryKeys.invoices.detail(invoiceId),
    queryFn: () => invoicesService.get(invoiceId),
  });

  return (
    <QueryBoundary
      query={invoice}
      errorTitle="This invoice could not be loaded"
      loading={
        <div aria-busy="true">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-6 h-40 w-full" />
        </div>
      }
    >
      {(data) => <InvoiceDetail invoice={data} />}
    </QueryBoundary>
  );
}

function InvoiceDetail({ invoice }: { invoice: Invoice }) {
  const navigate = useNavigate();
  const { can } = useCurrentUser();
  const [recordingPayment, setRecordingPayment] = useState(false);

  const canRecordPayment =
    can("record_payment") && PAYABLE.includes(invoice.status) && isPositiveAmount(invoice.outstanding_balance);

  return (
    <>
      <PageHeader
        back={{ to: "/invoices", label: "Invoices" }}
        title={
          <>
            Invoice {invoice.invoice_number}
            <StatusBadge type="invoice" status={invoice.status} />
            {invoice.collection_status !== "none" ? (
              <StatusBadge type="collection" status={invoice.collection_status} />
            ) : null}
          </>
        }
        description={
          <>
            Billed to{" "}
            <Link to={`/customers/${invoice.customer_id}`} className="font-medium text-zinc-900 underline underline-offset-2">
              {invoice.customer_name}
            </Link>
          </>
        }
        actions={
          <>
            <InvoiceActionsMenu invoice={invoice} size="md" onDeleted={() => navigate("/invoices", { replace: true })} />
            {CALLABLE.includes(invoice.status) ? (
              <Button asChild>
                <Link to={`/voice-agent?customer_id=${invoice.customer_id}&invoice_id=${invoice.id}`}>
                  <Phone />
                  Start call
                </Link>
              </Button>
            ) : null}
            {canRecordPayment ? (
              <Button variant="primary" onClick={() => setRecordingPayment(true)}>
                Record payment
              </Button>
            ) : null}
          </>
        }
      />

      <div className="mb-4 grid grid-cols-2 gap-3 md:grid-cols-3">
        <StatTile label="Invoice amount" value={<Money amount={invoice.amount} currency={invoice.currency} />} />
        <StatTile
          label="Outstanding balance"
          value={<Money amount={invoice.outstanding_balance} currency={invoice.currency} />}
        />
        <StatTile
          label="Due date"
          value={formatDate(invoice.due_date)}
          detail={invoice.days_overdue > 0 ? `${invoice.days_overdue} days overdue` : null}
        />
      </div>

      <div className="grid items-start gap-4 xl:grid-cols-[22rem_1fr]">
        <Card>
          <CardHeader title="Details" />
          <CardContent>
            <DetailList
              items={[
                { label: "Issue date", value: formatDate(invoice.issue_date) },
                { label: "Due date", value: formatDate(invoice.due_date) },
                { label: "Currency", value: invoice.currency },
                { label: "PO number", value: invoice.po_number },
                { label: "Description", value: invoice.description },
                { label: "Created", value: formatDateTime(invoice.created_at) },
              ]}
            />
          </CardContent>
        </Card>

        <div className="flex min-w-0 flex-col gap-4">
          <PaymentsCard invoice={invoice} />
          <InvoiceCollections invoice={invoice} />
        </div>
      </div>

      <RecordPaymentDialog open={recordingPayment} onOpenChange={setRecordingPayment} invoice={invoice} />
    </>
  );
}

function PaymentsCard({ invoice }: { invoice: Invoice }) {
  const { can } = useCurrentUser();
  const payments = useQuery({
    queryKey: queryKeys.invoices.payments(invoice.id),
    queryFn: () => invoicesService.listPayments(invoice.id),
  });

  const columns: Column<Payment>[] = [
    { id: "date", header: "Received", className: "whitespace-nowrap", cell: (payment) => formatDate(payment.received_date) },
    { id: "method", header: "Method", cell: (payment) => PAYMENT_METHOD_LABELS[payment.method] },
    { id: "reference", header: "Reference", cell: (payment) => payment.reference || "—" },
    {
      id: "amount",
      header: "Amount",
      align: "right",
      cell: (payment) => <Money amount={payment.amount} currency={invoice.currency} />,
    },
  ];

  return (
    <Card className="overflow-hidden">
      <CardHeader title="Payments" />
      <DataTable
        embedded
        label="Payments on this invoice"
        columns={columns}
        rows={payments.data}
        rowKey={(payment) => payment.id}
        query={payments}
        empty={{
          title: "No payments recorded",
          description: can("record_payment")
            ? undefined
            : "Payments are recorded by a finance manager or an admin.",
        }}
      />
    </Card>
  );
}
