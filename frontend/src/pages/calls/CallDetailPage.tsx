import { useQuery } from "@tanstack/react-query";
import { Link, useParams } from "react-router-dom";

import { DetailList } from "@/components/common/DetailList";
import { EmptyState } from "@/components/common/EmptyState";
import { PageHeader } from "@/components/common/PageHeader";
import { QueryBoundary } from "@/components/common/QueryBoundary";
import { StatusBadge } from "@/components/common/StatusBadge";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { conversationsService } from "@/services/conversations";
import { queryKeys } from "@/services/queryKeys";
import type { ConversationDetail, Message, MessageRole } from "@/types/api";
import { formatDateTime, formatDuration, formatLatency } from "@/utils/dates";
import { humanize } from "@/utils/labels";

import { ToolExecutionList } from "./ToolExecutionList";

const ACTIVE_CALL_REFRESH_MS = 5000;

export function CallDetailPage() {
  const { conversationId = "" } = useParams();
  const call = useQuery({
    queryKey: queryKeys.conversations.detail(conversationId),
    queryFn: () => conversationsService.get(conversationId),
    // A call still in progress keeps gaining turns.
    refetchInterval: (query) => (query.state.data?.status === "active" ? ACTIVE_CALL_REFRESH_MS : false),
  });

  return (
    <QueryBoundary
      query={call}
      errorTitle="This call could not be loaded"
      loading={
        <div aria-busy="true">
          <Skeleton className="h-6 w-56" />
          <Skeleton className="mt-6 h-64 w-full" />
        </div>
      }
    >
      {(data) => <CallDetail call={data} />}
    </QueryBoundary>
  );
}

function CallDetail({ call }: { call: ConversationDetail }) {
  const messages = [...call.messages].sort((a, b) => a.sequence - b.sequence);
  const timedTurns = messages.filter((message) => message.role === "assistant" && message.total_latency_ms != null);
  const failedTools = call.tool_executions.filter((execution) => execution.status === "error");

  return (
    <>
      <PageHeader
        back={{ to: "/calls", label: "Call History" }}
        title={
          <>
            Call with {call.customer_name}
            {call.outcome ? (
              <StatusBadge type="outcome" status={call.outcome} />
            ) : (
              <StatusBadge type="conversation" status={call.status} />
            )}
          </>
        }
        description={`Started ${formatDateTime(call.started_at)}`}
      />

      {call.error || failedTools.length > 0 ? (
        <div role="alert" className="mb-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 text-[13px] text-red-800">
          <p className="font-medium">This call ran into errors</p>
          <ul className="mt-1 list-inside list-disc">
            {call.error ? <li>{call.error}</li> : null}
            {failedTools.map((execution) => (
              <li key={execution.id}>
                <span className="font-mono text-xs">{execution.tool_name}</span> failed
                {execution.error_code ? ` (${execution.error_code})` : ""}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="grid items-start gap-4 xl:grid-cols-[22rem_1fr]">
        <div className="flex flex-col gap-4">
          <Card>
            <CardHeader title="Call" />
            <CardContent>
              <DetailList
                items={[
                  {
                    label: "Customer",
                    value: (
                      <Link to={`/customers/${call.customer_id}`} className="underline underline-offset-2">
                        {call.customer_name}
                      </Link>
                    ),
                  },
                  {
                    label: "Invoice",
                    value: call.invoice_id ? (
                      <Link to={`/invoices/${call.invoice_id}`} className="underline underline-offset-2">
                        {call.invoice_number}
                      </Link>
                    ) : (
                      "No specific invoice"
                    ),
                  },
                  { label: "Status", value: <StatusBadge type="conversation" status={call.status} /> },
                  { label: "Started", value: formatDateTime(call.started_at) },
                  { label: "Ended", value: call.ended_at ? formatDateTime(call.ended_at) : null },
                  { label: "Duration", value: formatDuration(call.duration_seconds) },
                  { label: "Channel", value: `${humanize(call.channel)}, ${call.direction}` },
                  { label: "Identity", value: call.identity_verified ? "Verified" : "Not verified" },
                  {
                    label: "Handoff",
                    value: call.handoff_requested ? (
                      <Link to="/handoffs" className="underline underline-offset-2">
                        Requested
                      </Link>
                    ) : (
                      "Not requested"
                    ),
                  },
                ]}
              />
            </CardContent>
          </Card>

          <Card>
            <CardHeader title="Summary" description="Written by the agent at the end of the call" />
            <CardContent>
              {call.summary ? (
                <p className="text-[13px] leading-relaxed text-zinc-900">{call.summary}</p>
              ) : (
                <p className="text-[13px] text-zinc-500">
                  {call.status === "active" ? "The call is still in progress." : "No summary was recorded."}
                </p>
              )}
            </CardContent>
          </Card>
        </div>

        <div className="flex min-w-0 flex-col gap-4">
          <Card>
            <CardHeader title="Transcript" />
            {messages.length === 0 ? (
              <EmptyState
                title="No transcript"
                description="Nothing was said on this call, or the transcript was removed under the retention policy."
              />
            ) : (
              <ol className="divide-y divide-zinc-100">
                {messages.map((message) => (
                  <TranscriptRow key={message.id} message={message} />
                ))}
              </ol>
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="Tool calls" description="Actions the agent took, in order. Expand one for its arguments and result." />
            {call.tool_executions.length === 0 ? (
              <EmptyState title="No tools were called" />
            ) : (
              <ToolExecutionList executions={call.tool_executions} />
            )}
          </Card>

          <Card className="overflow-hidden">
            <CardHeader title="Response latency" description="Time from the end of the customer's turn to the reply, by stage" />
            {timedTurns.length === 0 ? (
              <EmptyState title="No timings recorded" />
            ) : (
              <LatencyTable turns={timedTurns} />
            )}
          </Card>
        </div>
      </div>
    </>
  );
}

const SPEAKERS: Record<MessageRole, string> = { customer: "Customer", assistant: "Agent", system: "System" };

function TranscriptRow({ message }: { message: Message }) {
  return (
    <li className="grid grid-cols-[5rem_1fr] gap-3 px-4 py-2.5">
      <span className="pt-px text-xs font-medium text-zinc-500">{SPEAKERS[message.role]}</span>
      <div className="min-w-0">
        <p className={message.role === "system" ? "text-xs text-zinc-500" : "text-[13px] leading-relaxed text-zinc-900"}>
          {message.content}
        </p>
        {message.role === "assistant" && (message.total_latency_ms != null || message.audio_available === false) ? (
          <p className="mt-1 flex items-center gap-2 text-[11px] text-zinc-400 tabular-nums">
            {message.total_latency_ms != null ? `Replied in ${formatLatency(message.total_latency_ms)}` : null}
            {message.audio_available === false ? <Badge tone="muted">No server audio</Badge> : null}
          </p>
        ) : null}
      </div>
    </li>
  );
}

const STAGES: { header: string; value: (message: Message) => number | null }[] = [
  { header: "Speech to text", value: (message) => message.stt_latency_ms },
  { header: "Language model", value: (message) => message.llm_latency_ms },
  { header: "Tools", value: (message) => message.tool_latency_ms },
  { header: "Voice", value: (message) => message.tts_latency_ms },
  { header: "Total", value: (message) => message.total_latency_ms },
];

function LatencyTable({ turns }: { turns: Message[] }) {
  return (
    <div className="overflow-x-auto">
      <table aria-label="Latency by turn" className="w-full border-collapse text-[13px]">
        <thead>
          <tr>
            <th scope="col" className="h-9 border-b border-zinc-200 bg-zinc-50 px-4 text-left text-xs font-medium text-zinc-500">
              Turn
            </th>
            {STAGES.map((stage) => (
              <th
                key={stage.header}
                scope="col"
                className="h-9 border-b border-zinc-200 bg-zinc-50 px-4 text-right text-xs font-medium whitespace-nowrap text-zinc-500"
              >
                {stage.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {turns.map((turn, index) => (
            <tr key={turn.id} className="border-b border-zinc-100 last:border-0">
              <td className="h-9 px-4 text-zinc-600 tabular-nums">{index + 1}</td>
              {STAGES.map((stage) => (
                <td
                  key={stage.header}
                  className={`h-9 px-4 text-right tabular-nums ${stage.header === "Total" ? "font-medium text-zinc-900" : "text-zinc-700"}`}
                >
                  {formatLatency(stage.value(turn))}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
