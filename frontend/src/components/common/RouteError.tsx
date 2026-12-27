import { useRouteError } from "react-router-dom";

import { ErrorState } from "./ErrorState";

/** Shown when a page throws while rendering, so one broken screen does not blank the app. */
export function RouteError() {
  const error = useRouteError();
  return (
    <div className="flex min-h-64 items-center justify-center">
      <ErrorState error={error} title="This page ran into a problem" onRetry={() => window.location.reload()} />
    </div>
  );
}
