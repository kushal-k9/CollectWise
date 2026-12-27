import { createContext } from "react";

import type { LoginRequest, Organization, RegisterRequest, User } from "@/types/api";

export interface AuthSession {
  user: User;
  organization: Organization;
}

export interface AuthContextValue {
  /** null once it is known that nobody is signed in. */
  session: AuthSession | null;
  isRestoring: boolean;
  restoreError: unknown;
  retryRestore: () => void;
  login: (credentials: LoginRequest) => Promise<void>;
  register: (details: RegisterRequest) => Promise<void>;
  logout: () => Promise<void>;
  setOrganization: (organization: Organization) => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);
