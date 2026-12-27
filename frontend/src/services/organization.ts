import type { Organization, OrganizationUpdate } from "@/types/api";

import { request } from "./http";

export const organizationService = {
  get: () => request<Organization>("/organization"),
  update: (body: OrganizationUpdate) => request<Organization>("/organization", { method: "PATCH", body }),
};
