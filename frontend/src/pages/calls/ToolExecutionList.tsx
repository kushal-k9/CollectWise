import { ChevronRight } from "lucide-react";
import { useState } from "react";

import { StatusBadge } from "@/components/common/StatusBadge";
import type { ToolExecution } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatLatency } from "@/utils/dates";

export function ToolExecutionList({ executions }: { executions: ToolExecution[] }) {
  return (
    <ul className="divide-y divide-zinc-100">
      {executions.map((execution) => (
        <ToolExecutionRow key={execution.id} execution={execution} />
      ))}
    </ul>
  );
}

function ToolExecutionRow({ execution }: { execution: ToolExecution }) {
  const [expanded, setExpanded] = useState(false);
  const panelId = `tool-${execution.id}`;

  return (
    <li>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={panelId}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-zinc-50"
      >
        <ChevronRight className={cn("size-3.5 shrink-0 text-zinc-400 transition-transform", expanded && "rotate-90")} />
        <span className="min-w-0 flex-1 truncate font-mono text-xs text-zinc-900">{execution.tool_name}</span>
        {execution.error_code ? <span className="font-mono text-xs text-red-700">{execution.error_code}</span> : null}
        <StatusBadge type="tool" status={execution.status} />
        <span className="w-16 text-right text-xs text-zinc-500 tabular-nums">{formatLatency(execution.latency_ms)}</span>
      </button>
      {expanded ? (
        <div id={panelId} className="grid gap-3 bg-zinc-50 px-4 py-3 md:grid-cols-2">
          <JsonBlock title="Arguments" value={execution.arguments} />
          <JsonBlock title="Result" value={execution.result} />
        </div>
      ) : null}
    </li>
  );
}

function JsonBlock({ title, value }: { title: string; value: Record<string, unknown> }) {
  return (
    <div className="min-w-0">
      <p className="mb-1 text-xs font-medium text-zinc-500">{title}</p>
      <pre className="max-h-64 overflow-auto rounded-md border border-zinc-200 bg-white p-2.5 font-mono text-xs leading-relaxed text-zinc-800">
        {JSON.stringify(value, null, 2)}
      </pre>
    </div>
  );
}
