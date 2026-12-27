import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, type ReactNode } from "react";

import { AuthContext, type AuthContextValue, type AuthSession } from "@/hooks/authContext";
import { authService } from "@/services/auth";
import { ApiError, refreshSession, setSessionExpiredHandler } from "@/services/http";
import { queryKeys } from "@/services/queryKeys";
import type { AuthResponse, Organization } from "@/types/api";

function toSession(response: AuthResponse): AuthSession {
  return { user: response.user, organization: response.organization };
}

async function restoreSession(): Promise<AuthSession | null> {
  try {
    return toSession(await refreshSession());
  } catch (error) {
    // No cookie, or one that is expired or revoked: simply not signed in.
    if (error instanceof ApiError && (error.status === 401 || error.status === 403)) return null;
    throw error;
  }
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();

  const sessionQuery = useQuery({
    queryKey: queryKeys.session,
    queryFn: restoreSession,
    staleTime: Infinity,
    gcTime: Infinity,
    retry: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });

  const clearSession = useCallback(() => {
    queryClient.setQueryData<AuthSession | null>(queryKeys.session, null);
    // Cached records belong to the organization that just signed out.
    queryClient.removeQueries({ predicate: (query) => query.queryKey[0] !== queryKeys.session[0] });
  }, [queryClient]);

  useEffect(() => {
    setSessionExpiredHandler(clearSession);
    return () => setSessionExpiredHandler(null);
  }, [clearSession]);

  const { data, isPending, error, refetch } = sessionQuery;

  const value = useMemo<AuthContextValue>(
    () => ({
      session: data ?? null,
      isRestoring: isPending,
      restoreError: error,
      retryRestore: () => void refetch(),
      async login(credentials) {
        const response = await authService.login(credentials);
        queryClient.setQueryData<AuthSession | null>(queryKeys.session, toSession(response));
      },
      async register(details) {
        const response = await authService.register(details);
        queryClient.setQueryData<AuthSession | null>(queryKeys.session, toSession(response));
      },
      async logout() {
        try {
          await authService.logout();
        } finally {
          clearSession();
        }
      },
      setOrganization(organization: Organization) {
        queryClient.setQueryData<AuthSession | null>(queryKeys.session, (current) =>
          current ? { ...current, organization } : current,
        );
      },
    }),
    [data, isPending, error, refetch, queryClient, clearSession],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
