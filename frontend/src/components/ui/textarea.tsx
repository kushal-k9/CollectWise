import type { ComponentProps } from "react";

import { cn } from "@/utils/cn";

import { fieldClasses } from "./input";

export function Textarea({ className, rows = 3, ...props }: ComponentProps<"textarea">) {
  return <textarea rows={rows} className={cn(fieldClasses, "resize-y py-1.5 leading-5", className)} {...props} />;
}
