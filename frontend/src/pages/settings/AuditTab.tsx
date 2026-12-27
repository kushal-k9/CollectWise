import { keepPreviousData, useQuery } from "@tanstack/react-query";


import { DataTable, type Column } from "@/components/common/DataTable";
import { usePagination } from "@/hooks/usePagination";
import { auditLogsService } from "@/services/auditLogs";
import { queryKeys } from "@/services/queryKeys";
import type { ActivityItem, PageQuery } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { actorLabel, humanize } from "@/utils/labels";

const COLUMNS: Column<ActivityItem>[] = [
  { id: "time", header: "Time", className: "whitespace-nowrap", cell: (entry) => formatDateTime(entry.created_at) },
  { id: "actor", header: "Actor", className: "whitespace-nowrap", cell: (entry) => actorLabel(entry) },
  {
    id: "action",
    header: "Action",
    className: "whitespace-nowrap",
    cell: (entry) => <span className="font-mono text-xs">{entry.action}</span>,
  },
  { id: "entity", header: "Record", className: "whitespace-nowrap", cell: (entry) => humanize(entry.entity_type) },
  { id: "summary", header: "Summary", className: "min-w-72 whitespace-normal", cell: (entry) => entry.summary },
];

export function AuditTab() {
  const { page, pageSize, setPage } = usePagination(50);
  const listQuery: PageQuery = { page, page_size: pageSize };
  const entries = useQuery({
    queryKey: queryKeys.auditLogs.list(listQuery),
    queryFn: () => auditLogsService.list(listQuery),
    placeholderData: keepPreviousData,
  });

  return (
    <DataTable
      label="Audit log"
      columns={COLUMNS}
      rows={entries.data?.items}
      rowKey={(entry) => entry.id}
      query={entries}
      pagination={{ page, pageSize, total: entries.data?.total ?? 0, onPageChange: setPage }}
      empty={{ title: "No audit entries yet", description: "Changes made by staff and the voice agent are recorded here." }}
    />
  );
}
