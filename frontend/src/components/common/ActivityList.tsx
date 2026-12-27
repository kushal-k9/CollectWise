import type { ActivityItem } from "@/types/api";
import { formatDateTime } from "@/utils/dates";
import { actorLabel, humanize } from "@/utils/labels";

export function ActivityList({ items }: { items: ActivityItem[] }) {
  return (
    <ul className="divide-y divide-zinc-100">
      {items.map((item) => (
        <li key={item.id} className="px-4 py-2.5">
          <p className="text-[13px] text-zinc-900">{item.summary || humanize(item.action)}</p>
          <p className="mt-0.5 text-xs text-zinc-500">
            {actorLabel(item)} · {formatDateTime(item.created_at)}
          </p>
        </li>
      ))}
    </ul>
  );
}
