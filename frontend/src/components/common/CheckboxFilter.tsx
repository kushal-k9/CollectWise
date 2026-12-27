import { useId } from "react";

import { Checkbox } from "@/components/ui/checkbox";

interface CheckboxFilterProps {
  label: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}

export function CheckboxFilter({ label, checked, onCheckedChange }: CheckboxFilterProps) {
  const id = useId();
  return (
    <div className="flex h-8 items-center gap-2">
      <Checkbox id={id} checked={checked} onCheckedChange={(state) => onCheckedChange(state === true)} />
      <label htmlFor={id} className="text-[13px] whitespace-nowrap text-zinc-700">
        {label}
      </label>
    </div>
  );
}
