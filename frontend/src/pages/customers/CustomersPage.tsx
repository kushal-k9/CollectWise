import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ellipsis, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { toast } from "sonner";

import { CheckboxFilter } from "@/components/common/CheckboxFilter";
import { ConfirmDialog } from "@/components/common/ConfirmDialog";
import { DataTable, type Column } from "@/components/common/DataTable";
import { Money } from "@/components/common/Money";
import { PageHeader } from "@/components/common/PageHeader";
import { SearchInput } from "@/components/common/SearchInput";
import { Toolbar } from "@/components/common/Toolbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useCurrentUser } from "@/hooks/useAuth";
import { useDebounce } from "@/hooks/useDebounce";
import { usePagination } from "@/hooks/usePagination";
import { customersService } from "@/services/customers";
import { errorMessage } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import type { Customer, CustomerListQuery } from "@/types/api";

import { CustomerFormDialog } from "./CustomerFormDialog";

type DialogState = { mode: "create" } | { mode: "edit"; customer: Customer } | { mode: "delete"; customer: Customer } | null;

export function CustomersPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { organization } = useCurrentUser();
  const currency = organization.default_currency;

  const { page, pageSize, setPage, resetPage } = usePagination();
  const [search, setSearch] = useState("");
  const [hasOverdue, setHasOverdue] = useState(false);
  const [doNotContact, setDoNotContact] = useState(false);
  const [dialog, setDialog] = useState<DialogState>(null);
  const debouncedSearch = useDebounce(search);

  const listQuery: CustomerListQuery = {
    search: debouncedSearch.trim() || undefined,
    has_overdue: hasOverdue || undefined,
    do_not_contact: doNotContact || undefined,
    page,
    page_size: pageSize,
  };
  const customers = useQuery({
    queryKey: queryKeys.customers.list(listQuery),
    queryFn: () => customersService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  const remove = useMutation({
    mutationFn: (customer: Customer) => customersService.remove(customer.id),
    onSuccess: async (_, customer) => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.customers.all });
      toast.success(`${customer.company_name} deleted`);
      setDialog(null);
    },
    onError: (error) => toast.error(errorMessage(error)),
  });

  const filtered = Boolean(listQuery.search) || hasOverdue || doNotContact;

  const columns: Column<Customer>[] = [
    {
      id: "customer",
      header: "Customer",
      cell: (customer) => (
        <div className="flex items-center gap-2">
          <div className="min-w-0">
            <p className="truncate font-medium text-zinc-900">{customer.company_name}</p>
            <p className="text-xs text-zinc-500">{customer.customer_number}</p>
          </div>
          {customer.do_not_contact ? <Badge tone="muted">Do not contact</Badge> : null}
        </div>
      ),
    },
    {
      id: "contact",
      header: "Contact",
      cell: (customer) => (
        <>
          <p className="truncate">{customer.contact_person || "—"}</p>
          <p className="truncate text-xs text-zinc-500">{customer.email || customer.phone}</p>
        </>
      ),
    },
    {
      id: "outstanding",
      header: "Outstanding",
      align: "right",
      cell: (customer) => <Money amount={customer.outstanding_balance} currency={currency} />,
    },
    {
      id: "overdue",
      header: "Overdue",
      align: "right",
      cell: (customer) => <Money amount={customer.overdue_balance} currency={currency} />,
    },
    {
      id: "overdue_invoices",
      header: "Overdue invoices",
      align: "right",
      cell: (customer) =>
        customer.overdue_invoice_count > 0 ? (
          <Badge tone="warning">{customer.overdue_invoice_count}</Badge>
        ) : (
          <span className="text-zinc-400">0</span>
        ),
    },
    {
      id: "actions",
      header: "",
      align: "right",
      className: "w-10",
      cell: (customer) => (
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" className="w-7 px-0" aria-label={`Actions for ${customer.company_name}`}>
              <Ellipsis />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onSelect={() => setDialog({ mode: "edit", customer })}>
              <Pencil />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem destructive onSelect={() => setDialog({ mode: "delete", customer })}>
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Customers"
        description="Companies you invoice, with their balances and contact preferences."
        actions={
          <Button variant="primary" onClick={() => setDialog({ mode: "create" })}>
            <Plus />
            New customer
          </Button>
        }
      />

      <Toolbar>
        <SearchInput
          value={search}
          onChange={(value) => {
            setSearch(value);
            resetPage();
          }}
          placeholder="Search customers"
        />
        <CheckboxFilter
          label="Has overdue invoices"
          checked={hasOverdue}
          onCheckedChange={(checked) => {
            setHasOverdue(checked);
            resetPage();
          }}
        />
        <CheckboxFilter
          label="Do not contact"
          checked={doNotContact}
          onCheckedChange={(checked) => {
            setDoNotContact(checked);
            resetPage();
          }}
        />
      </Toolbar>

      <DataTable
        label="Customers"
        columns={columns}
        rows={customers.data?.items}
        rowKey={(customer) => customer.id}
        query={customers}
        onRowClick={(customer) => navigate(`/customers/${customer.id}`)}
        pagination={{ page, pageSize, total: customers.data?.total ?? 0, onPageChange: setPage }}
        empty={
          filtered
            ? { title: "No customers match these filters", description: "Change the search or clear a filter." }
            : {
                title: "No customers yet",
                description: "Add a customer here, or import invoices from CSV to create customers in bulk.",
              }
        }
      />

      <CustomerFormDialog
        open={dialog?.mode === "create" || dialog?.mode === "edit"}
        onOpenChange={(open) => !open && setDialog(null)}
        customer={dialog?.mode === "edit" ? dialog.customer : undefined}
      />
      <ConfirmDialog
        open={dialog?.mode === "delete"}
        onOpenChange={(open) => !open && setDialog(null)}
        title="Delete customer"
        description={
          dialog?.mode === "delete"
            ? `${dialog.customer.company_name} will be removed. Customers with invoices cannot be deleted.`
            : null
        }
        confirmLabel="Delete customer"
        destructive
        isPending={remove.isPending}
        onConfirm={() => dialog?.mode === "delete" && remove.mutate(dialog.customer)}
      />
    </>
  );
}
