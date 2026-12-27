import { useCallback, useState } from "react";

export const DEFAULT_PAGE_SIZE = 25;

interface Pagination {
  page: number;
  pageSize: number;
  setPage: (page: number) => void;
  /** Call when filters change, so a filtered list does not open on a page that no longer exists. */
  resetPage: () => void;
}

export function usePagination(pageSize: number = DEFAULT_PAGE_SIZE): Pagination {
  const [page, setPage] = useState(1);
  const resetPage = useCallback(() => setPage(1), []);
  return { page, pageSize, setPage, resetPage };
}
