import { useContext } from "react";

import type { Organization, User } from "@/types/api";
import { can, type Permission } from "@/utils/permissions";

import { AuthContext, type AuthContextValue } from "./authContext";

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}

interface CurrentUser {
  user: User;
  organization: Organization;
  can: (permission: Permission) => boolean;
}

/** For screens behind the sign-in gate, where a session is guaranteed. */
export function useCurrentUser(): CurrentUser {
  const { session } = useAuth();
  if (!session) throw new Error("useCurrentUser must be used on a signed-in route");
  const { user, organization } = session;
  return { user, organization, can: (permission) => can(user.role, permission) };
}
