import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { Check, ChevronsUpDown } from "lucide-react";
import { useState } from "react";

import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useDebounce } from "@/hooks/useDebounce";
import { customersService } from "@/services/customers";
import { errorMessage } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import type { Customer, CustomerListQuery } from "@/types/api";
import { cn } from "@/utils/cn";

interface CustomerPickerProps {
  id?: string;
  value: Customer | null;
  onChange: (customer: Customer) => void;
  disabled?: boolean;
  invalid?: boolean;
}

const RESULT_LIMIT = 20;

export function CustomerPicker({ id, value, onChange, disabled, invalid }: CustomerPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const debouncedSearch = useDebounce(search);

  const listQuery: CustomerListQuery = { search: debouncedSearch.trim(), page: 1, page_size: RESULT_LIMIT };
  const customers = useQuery({
    queryKey: queryKeys.customers.list(listQuery),
    queryFn: () => customersService.list(listQuery),
    enabled: open,
    placeholderData: keepPreviousData,
  });

  const select = (customer: Customer) => {
    onChange(customer);
    setOpen(false);
    setSearch("");
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        disabled={disabled}
        aria-invalid={invalid}
        className="flex h-8 w-full items-center justify-between gap-2 rounded-md border border-zinc-300 bg-white px-2.5 text-left text-[13px] disabled:cursor-not-allowed disabled:bg-zinc-50 disabled:text-zinc-500 aria-invalid:border-red-400"
      >
        <span className={cn("truncate", !value && "text-zinc-400")}>{value ? value.company_name : "Select a customer"}</span>
        <ChevronsUpDown className="size-3.5 shrink-0 text-zinc-500" />
      </PopoverTrigger>
      <PopoverContent className="w-(--radix-popover-trigger-width) min-w-64 p-0">
        <div className="border-b border-zinc-200 p-2">
          <Input
            autoFocus
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search by name or customer number"
            aria-label="Search customers"
          />
        </div>
        <ul className="max-h-64 overflow-y-auto p-1">
          {customers.data?.items.map((customer) => (
            <li key={customer.id}>
              <button
                type="button"
                onClick={() => select(customer)}
                className="flex w-full items-center justify-between gap-3 rounded-sm px-2 py-1.5 text-left hover:bg-zinc-100 focus-visible:bg-zinc-100 focus-visible:outline-none"
              >
                <span className="min-w-0">
                  <span className="block truncate text-[13px] text-zinc-900">{customer.company_name}</span>
                  <span className="block text-xs text-zinc-500">{customer.customer_number}</span>
                </span>
                {customer.id === value?.id ? <Check className="size-3.5 shrink-0 text-zinc-700" /> : null}
              </button>
            </li>
          ))}
        </ul>
        {customers.isPending ? <p className="px-3 pb-3 text-xs text-zinc-500">Loading customers…</p> : null}
        {customers.error ? (
          <p role="alert" className="px-3 pb-3 text-xs text-red-700">
            {errorMessage(customers.error)}
          </p>
        ) : null}
        {customers.data?.items.length === 0 ? (
          <p className="px-3 pb-3 text-xs text-zinc-500">
            {debouncedSearch.trim() ? "No customers match this search." : "No customers yet."}
          </p>
        ) : null}
      </PopoverContent>
    </Popover>
  );
}
