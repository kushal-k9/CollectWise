import type { ReactNode } from "react";

import { ErrorState } from "./ErrorState";

interface QueryBoundaryProps<T> {
  query: { data: T | undefined; error: unknown; refetch: () => unknown };
  loading: ReactNode;
  children: (data: T) => ReactNode;
  errorTitle?: string;
}

/** Renders the loading, error and loaded states of one query. Data already on screen survives a failed refetch. */
export function QueryBoundary<T>({ query, loading, children, errorTitle }: QueryBoundaryProps<T>) {
  if (query.data !== undefined) return <>{children(query.data)}</>;
  if (query.error) return <ErrorState error={query.error} title={errorTitle} onRetry={() => void query.refetch()} />;
  return <>{loading}</>;
}
