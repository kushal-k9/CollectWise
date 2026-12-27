import type { ReactNode } from "react";

import { Skeleton } from "@/components/ui/skeleton";

interface StatTileProps {
  label: string;
  value: ReactNode;
  detail?: ReactNode;
  isLoading?: boolean;
}

export function StatTile({ label, value, detail, isLoading = false }: StatTileProps) {
  return (
    <div className="rounded-md border border-zinc-200 bg-white px-4 py-3">
      <p className="text-xs text-zinc-500">{label}</p>
      {isLoading ? (
        <Skeleton className="mt-2 h-6 w-24" />
      ) : (
        <p className="mt-1 text-xl font-semibold tracking-tight text-zinc-900">{value}</p>
      )}
      {detail && !isLoading ? <p className="mt-0.5 text-xs text-zinc-500">{detail}</p> : null}
    </div>
  );
}
