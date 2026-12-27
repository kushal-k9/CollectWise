import type { ReactNode } from "react";
import { Navigate, Outlet, useLocation } from "react-router-dom";

import { useAuth } from "@/hooks/useAuth";

import { ErrorState } from "./ErrorState";

interface LocationState {
  from?: string;
}

function SessionGate({ children }: { children: (signedIn: boolean) => ReactNode }) {
  const { session, isRestoring, restoreError, retryRestore } = useAuth();

  if (isRestoring) {
    return (
      <div className="flex h-dvh items-center justify-center text-[13px] text-zinc-500" role="status">
        Loading your workspace…
      </div>
    );
  }
  if (restoreError && !session) {
    return (
      <div className="flex h-dvh items-center justify-center">
        <ErrorState error={restoreError} title="CollectWise could not be reached" onRetry={retryRestore} />
      </div>
    );
  }
  return <>{children(session !== null)}</>;
}

export function ProtectedRoute() {
  const location = useLocation();
  const from = `${location.pathname}${location.search}`;
  return (
    <SessionGate>
      {(signedIn) =>
        signedIn ? <Outlet /> : <Navigate to="/login" replace state={{ from } satisfies LocationState} />
      }
    </SessionGate>
  );
}

export function GuestRoute() {
  const location = useLocation();
  const from = (location.state as LocationState | null)?.from ?? "/";
  return <SessionGate>{(signedIn) => (signedIn ? <Navigate to={from} replace /> : <Outlet />)}</SessionGate>;
}
