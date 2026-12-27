import { useQuery } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";

import { DataTable, type Column } from "@/components/common/DataTable";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { conversationsService } from "@/services/conversations";
import { queryKeys } from "@/services/queryKeys";
import type { Conversation, ConversationListQuery } from "@/types/api";
import { formatDateTime, formatDuration } from "@/utils/dates";

const QUERY: ConversationListQuery = { page: 1, page_size: 5 };

const COLUMNS: Column<Conversation>[] = [
  { id: "customer", header: "Customer", cell: (call) => <span className="font-medium">{call.customer_name}</span> },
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
  { id: "started", header: "Started", className: "whitespace-nowrap", cell: (call) => formatDateTime(call.started_at) },
  { id: "duration", header: "Duration", align: "right", cell: (call) => formatDuration(call.duration_seconds) },
];

export function RecentCalls() {
  const navigate = useNavigate();
  const calls = useQuery({
    queryKey: queryKeys.conversations.list(QUERY),
    queryFn: () => conversationsService.list(QUERY),
  });

  return (
    <Card className="overflow-hidden">
      <CardHeader
        title="Recent AI calls"
        action={
          <Button asChild variant="ghost" size="sm">
            <Link to="/calls">View all</Link>
          </Button>
        }
      />
      <DataTable
        embedded
        label="Recent AI calls"
        columns={COLUMNS}
        rows={calls.data?.items}
        rowKey={(call) => call.id}
        query={calls}
        onRowClick={(call) => navigate(`/calls/${call.id}`)}
        empty={{ title: "No calls yet", description: "Calls placed from the AI Voice Agent page are listed here." }}
      />
    </Card>
  );
}
