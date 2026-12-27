import { useQuery } from "@tanstack/react-query";

import { ActivityList } from "@/components/common/ActivityList";
import { EmptyState } from "@/components/common/EmptyState";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { Card, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { dashboardService } from "@/services/dashboard";
import { queryKeys } from "@/services/queryKeys";

const LIMIT = 15;

export function RecentActivity() {
  const activity = useQuery({
    queryKey: queryKeys.dashboard.activity(LIMIT),
    queryFn: () => dashboardService.activity(LIMIT),
  });

  return (
    <Card>
      <CardHeader title="Recent activity" description="Changes made by staff, the voice agent and scheduled jobs" />
      <div className="max-h-96 overflow-y-auto">
        <QueryBoundary
          query={activity}
          loading={
            <div className="flex flex-col gap-3 p-4">
              {Array.from({ length: 5 }, (_, index) => (
                <Skeleton key={index} className="h-8 w-full" />
              ))}
            </div>
          }
        >
          {(items) =>
            items.length === 0 ? (
              <EmptyState title="No activity yet" description="Payments, promises, disputes and calls will be listed here." />
            ) : (
              <ActivityList items={items} />
            )
          }
        </QueryBoundary>
      </div>
    </Card>
  );
}
