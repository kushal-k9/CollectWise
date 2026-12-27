import { ChevronLeft, ChevronRight } from "lucide-react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/utils/cn";

import { EmptyState } from "./EmptyState";
import { ErrorState } from "./ErrorState";

export interface Column<T> {
  id: string;
  header: string;
  align?: "left" | "right";
  /** Applied to both the header and body cells, for widths and wrapping. */
  className?: string;
  cell: (row: T) => ReactNode;
}

interface TableQuery {
  isPending: boolean;
  error: unknown;
  refetch: () => unknown;
  isPlaceholderData?: boolean;
}

interface PaginationProps {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (page: number) => void;
}

interface DataTableProps<T> {
  /** Names the table for assistive technology. */
  label: string;
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  query: TableQuery;
  empty: { title: string; description?: ReactNode; action?: ReactNode };
  onRowClick?: (row: T) => void;
  pagination?: PaginationProps;
  /** Sits inside a card: no border of its own and no height limit. */
  embedded?: boolean;
}

const SKELETON_ROWS = 6;
const INTERACTIVE = 'a, button, input, select, textarea, label, [role="menu"], [role="dialog"]';

// Clicks on controls inside a row, including menus rendered in a portal, must not also open the row.
function isFromControl(event: MouseEvent | KeyboardEvent): boolean {
  return event.target instanceof Element && event.target.closest(INTERACTIVE) !== null;
}

export function DataTable<T>({
  label,
  columns,
  rows,
  rowKey,
  query,
  empty,
  onRowClick,
  pagination,
  embedded = false,
}: DataTableProps<T>) {
  const failed = rows === undefined && Boolean(query.error);
  const loading = rows === undefined && !failed;
  const isEmpty = rows !== undefined && rows.length === 0;

  return (
    <div className={cn("overflow-hidden bg-white", !embedded && "rounded-md border border-zinc-200")}>
      <div className={cn("overflow-auto", !embedded && "max-h-[calc(100dvh-13.5rem)]")}>
        <table aria-label={label} aria-busy={loading} className="w-full border-collapse text-[13px]">
          <thead>
            <tr>
              {columns.map((column) => (
                <th
                  key={column.id}
                  scope="col"
                  className={cn(
                    "sticky top-0 z-10 h-9 border-b border-zinc-200 bg-zinc-50 px-3 text-xs font-medium whitespace-nowrap text-zinc-500",
                    column.align === "right" ? "text-right" : "text-left",
                    column.className,
                  )}
                >
                  {column.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className={cn(query.isPlaceholderData && "opacity-60")}>
            {loading
              ? Array.from({ length: SKELETON_ROWS }, (_, index) => (
                  <tr key={index} className="border-b border-zinc-100 last:border-0">
                    {columns.map((column) => (
                      <td key={column.id} className="h-10 px-3">
                        <Skeleton className={cn("h-3.5 w-24", column.align === "right" && "ml-auto w-16")} />
                      </td>
                    ))}
                  </tr>
                ))
              : rows?.map((row) => (
                  <tr
                    key={rowKey(row)}
                    tabIndex={onRowClick ? 0 : undefined}
                    onClick={onRowClick ? (event) => !isFromControl(event) && onRowClick(row) : undefined}
                    onKeyDown={
                      onRowClick
                        ? (event) => event.key === "Enter" && !isFromControl(event) && onRowClick(row)
                        : undefined
                    }
                    className={cn(
                      "border-b border-zinc-100 last:border-0",
                      onRowClick && "cursor-pointer hover:bg-zinc-50 focus-visible:bg-zinc-50 focus-visible:outline-none",
                    )}
                  >
                    {columns.map((column) => (
                      <td
                        key={column.id}
                        className={cn(
                          "h-10 px-3 py-1.5 whitespace-nowrap text-zinc-800",
                          column.align === "right" && "text-right tabular-nums",
                          column.className,
                        )}
                      >
                        {column.cell(row)}
                      </td>
                    ))}
                  </tr>
                ))}
          </tbody>
        </table>
        {failed ? <ErrorState error={query.error} onRetry={() => void query.refetch()} /> : null}
        {isEmpty ? <EmptyState {...empty} /> : null}
      </div>
      {pagination && rows !== undefined && pagination.total > 0 ? <Pagination {...pagination} /> : null}
    </div>
  );
}

function Pagination({ page, pageSize, total, onPageChange }: PaginationProps) {
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const first = (page - 1) * pageSize + 1;
  const last = Math.min(page * pageSize, total);

  return (
    <div className="flex h-10 items-center justify-between gap-3 border-t border-zinc-200 px-3 text-xs text-zinc-500">
      <span className="tabular-nums">
        {first}–{last} of {total}
      </span>
      <div className="flex items-center gap-1">
        <span className="mr-2 tabular-nums">
          Page {page} of {pageCount}
        </span>
        <Button
          size="sm"
          className="w-7 px-0"
          aria-label="Previous page"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
        >
          <ChevronLeft />
        </Button>
        <Button
          size="sm"
          className="w-7 px-0"
          aria-label="Next page"
          disabled={page >= pageCount}
          onClick={() => onPageChange(page + 1)}
        >
          <ChevronRight />
        </Button>
      </div>
    </div>
  );
}
