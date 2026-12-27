import { useEffect, useState } from "react";

/** Seconds since `startedAt`, updated once a second while `running` and frozen when it stops. */
export function useCallTimer(startedAt: number, running: boolean): number {
  const [elapsed, setElapsed] = useState(0);

  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setElapsed((Date.now() - startedAt) / 1000), 1000);
    return () => window.clearInterval(timer);
  }, [startedAt, running]);

  return elapsed;
}
