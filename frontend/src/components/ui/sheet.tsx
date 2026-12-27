import { X } from "lucide-react";
import { Dialog as DialogPrimitive } from "radix-ui";
import type { ComponentProps, ReactNode } from "react";

import { cn } from "@/utils/cn";

export const Sheet = DialogPrimitive.Root;

const SIDES = {
  right: "right-0 border-l animate-slide-in-right",
  left: "left-0 border-r animate-slide-in-left",
} as const;

interface SheetContentProps extends ComponentProps<typeof DialogPrimitive.Content> {
  side?: keyof typeof SIDES;
  /** Read by screen readers; shown only when `header` is not supplied. */
  title: string;
  header?: ReactNode;
}

export function SheetContent({ side = "right", title, header, className, children, ...props }: SheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 animate-fade-in bg-zinc-950/30" />
      <DialogPrimitive.Content
        aria-describedby={undefined}
        className={cn(
          "fixed inset-y-0 z-50 flex w-full max-w-md flex-col border-zinc-200 bg-white shadow-overlay",
          SIDES[side],
          className,
        )}
        {...props}
      >
        <div className="flex min-h-12 items-center justify-between gap-3 border-b border-zinc-200 py-2 pr-3 pl-5">
          <DialogPrimitive.Title className="min-w-0 text-[15px] font-semibold text-zinc-900">
            {header ?? title}
          </DialogPrimitive.Title>
          <DialogPrimitive.Close
            aria-label="Close"
            className="flex size-7 shrink-0 items-center justify-center rounded-md text-zinc-500 hover:bg-zinc-100 hover:text-zinc-900"
          >
            <X className="size-4" />
          </DialogPrimitive.Close>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}
