import { Outlet } from "react-router-dom";

export function AuthLayout() {
  return (
    <div className="flex min-h-dvh flex-col items-center bg-zinc-50 px-4 py-12 sm:py-20">
      <div className="mb-6 flex items-center gap-2">
        <span aria-hidden className="flex size-6 items-center justify-center rounded bg-accent text-xs font-semibold text-white">
          C
        </span>
        <span className="text-[15px] font-semibold tracking-tight text-zinc-900">CollectWise</span>
      </div>
      <main className="w-full max-w-sm rounded-md border border-zinc-200 bg-white p-6">
        <Outlet />
      </main>
    </div>
  );
}
