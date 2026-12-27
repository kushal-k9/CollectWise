import type { ActivityItem, AgingBucket, CollectionPoint, DashboardSummary } from "@/types/api";

import { request } from "./http";

export const dashboardService = {
  summary: () => request<DashboardSummary>("/dashboard/summary"),
  aging: () => request<AgingBucket[]>("/dashboard/aging"),
  collections: (months: number) => request<CollectionPoint[]>("/dashboard/collections", { query: { months } }),
  activity: (limit: number) => request<ActivityItem[]>("/dashboard/activity", { query: { limit } }),
};
