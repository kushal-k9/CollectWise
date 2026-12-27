import type { DecimalString } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatMoney } from "@/utils/money";

interface MoneyProps {
  amount: DecimalString | null | undefined;
  currency: string;
  className?: string;
}

export function Money({ amount, currency, className }: MoneyProps) {
  return <span className={cn("tabular-nums", className)}>{formatMoney(amount, currency)}</span>;
}
