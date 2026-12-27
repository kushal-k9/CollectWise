import type { CallAnalytics, ISODate } from "@/types/api";

import { request } from "./http";

export const analyticsService = {
  calls: (from: ISODate, to: ISODate) => request<CallAnalytics>("/analytics/calls", { query: { from, to } }),
};
