import type { ActivityItem, Page, PageQuery } from "@/types/api";

import { request } from "./http";

export const auditLogsService = {
  list: (query: PageQuery) => request<Page<ActivityItem>>("/audit-logs", { query }),
};
