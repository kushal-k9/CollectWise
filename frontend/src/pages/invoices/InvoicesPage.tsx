import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Plus, Upload } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";

import { CheckboxFilter } from "@/components/common/CheckboxFilter";
import { DataTable, type Column } from "@/components/common/DataTable";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { SearchInput } from "@/components/common/SearchInput";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Toolbar } from "@/components/common/Toolbar";
import { Button } from "@/components/ui/button";
import { Select, type SelectOption } from "@/components/ui/select";
import { useCurrentUser } from "@/hooks/useAuth";
import { useDebounce } from "@/hooks/useDebounce";
import { usePagination } from "@/hooks/usePagination";
import { invoicesService } from "@/services/invoices";
import { queryKeys } from "@/services/queryKeys";
import type { Invoice, InvoiceListQuery, InvoiceStatus } from "@/types/api";
import { formatDate } from "@/utils/dates";
import { INVOICE_STATUS_LABELS } from "@/utils/labels";

import { InvoiceActionsMenu } from "./InvoiceActionsMenu";
import { InvoiceFormDialog } from "./InvoiceFormDialog";
import { InvoiceImportDialog } from "./InvoiceImportDialog";

type StatusFilter = InvoiceStatus | "all";

const STATUS_OPTIONS: SelectOption<StatusFilter>[] = [
  { value: "all", label: "All statuses" },
  ...(Object.entries(INVOICE_STATUS_LABELS) as [InvoiceStatus, string][]).map(([value, label]) => ({ value, label })),
];

const COLUMNS: Column<Invoice>[] = [
  {
    id: "number",
    header: "Invoice",
    cell: (invoice) => <span className="font-medium text-zinc-900">{invoice.invoice_number}</span>,
  },
  { id: "customer", header: "Customer", cell: (invoice) => invoice.customer_name },
  { id: "issued", header: "Issued", className: "whitespace-nowrap", cell: (invoice) => formatDate(invoice.issue_date) },
  {
    id: "due",
    header: "Due",
    className: "whitespace-nowrap",
    cell: (invoice) => (
      <>
        {formatDate(invoice.due_date)}
        {invoice.days_overdue > 0 ? (
          <span className="ml-2 text-xs text-amber-700 tabular-nums">{invoice.days_overdue}d overdue</span>
        ) : null}
      </>
    ),
  },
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
    cell: (invoice) => <Money amount={invoice.outstanding_balance} currency={invoice.currency} className="font-medium" />,
  },
  { id: "status", header: "Status", cell: (invoice) => <StatusBadge type="invoice" status={invoice.status} /> },
  {
    id: "collection",
    header: "Collection",
    cell: (invoice) =>
      invoice.collection_status === "none" ? (
        <span className="text-zinc-400">—</span>
      ) : (
        <StatusBadge type="collection" status={invoice.collection_status} />
      ),
  },
  {
    id: "actions",
    header: "",
    align: "right",
    className: "w-10",
    cell: (invoice) => <InvoiceActionsMenu invoice={invoice} />,
  },
];

export function InvoicesPage() {
  const navigate = useNavigate();
  const { can } = useCurrentUser();
  const { page, pageSize, setPage, resetPage } = usePagination();
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState<StatusFilter>("all");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState(false);
  const debouncedSearch = useDebounce(search);

  const listQuery: InvoiceListQuery = {
    search: debouncedSearch.trim() || undefined,
    status: status === "all" ? undefined : status,
    overdue: overdueOnly || undefined,
    page,
    page_size: pageSize,
  };
  const invoices = useQuery({
    queryKey: queryKeys.invoices.list(listQuery),
    queryFn: () => invoicesService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  const filtered = Boolean(listQuery.search) || status !== "all" || overdueOnly;

  return (
    <>
      <PageHeader
        title="Invoices"
        description="Every invoice issued, with what is still owed and where collection stands."
        actions={
          <>
            {can("import_invoices") ? (
              <Button onClick={() => setImporting(true)}>
                <Upload />
                Import CSV
              </Button>
            ) : null}
            <Button variant="primary" onClick={() => setCreating(true)}>
              <Plus />
              New invoice
            </Button>
          </>
        }
      />

      <Toolbar>
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            resetPage();
          }}
          placeholder="Search invoices or customers"
          className="sm:w-72"
        />
        <Select
          aria-label="Filter by status"
          className="w-44"
          value={status}
          options={STATUS_OPTIONS}
          onValueChange={(value) => {
            setStatus(value);
            resetPage();
          }}
        />
        <CheckboxFilter
          label="Overdue only"
          checked={overdueOnly}
          onCheckedChange={(checked) => {
            setOverdueOnly(checked);
            resetPage();
          }}
        />
      </Toolbar>

      <DataTable
        label="Invoices"
        columns={COLUMNS}
        rows={invoices.data?.items}
        rowKey={(invoice) => invoice.id}
        query={invoices}
        onRowClick={(invoice) => navigate(`/invoices/${invoice.id}`)}
        pagination={{ page, pageSize, total: invoices.data?.total ?? 0, onPageChange: setPage }}
        empty={
          filtered
            ? {
                title: overdueOnly && status === "all" && !listQuery.search ? "No overdue invoices" : "No invoices match these filters",
                description: "Change the search or clear a filter.",
              }
            : { title: "No invoices yet", description: "Create an invoice, or import your receivables from a CSV file." }
        }
      />

      <InvoiceFormDialog open={creating} onOpenChange={setCreating} />
      <InvoiceImportDialog open={importing} onOpenChange={setImporting} />
    </>
  );
}
