import type { UserRole } from "@/types/api";

export type Permission =
  | "record_payment"
  | "import_invoices"
  | "cancel_invoice"
  | "resolve_dispute"
  | "assign_work"
  | "override_calling_hours"
  | "manage_team"
  | "view_audit_log"
  | "edit_organization";

const MANAGER_PERMISSIONS: readonly Permission[] = [
  "record_payment",
  "import_invoices",
  "cancel_invoice",
  "resolve_dispute",
  "assign_work",
  "override_calling_hours",
];

const ADMIN_PERMISSIONS: readonly Permission[] = [
  ...MANAGER_PERMISSIONS,
  "manage_team",
  "view_audit_log",
  "edit_organization",
];

const PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  finance_agent: [],
  finance_manager: MANAGER_PERMISSIONS,
  admin: ADMIN_PERMISSIONS,
};

/** Controls what the interface offers. The API enforces the same rules independently. */
export function can(role: UserRole, permission: Permission): boolean {
  return PERMISSIONS[role].includes(permission);
}
