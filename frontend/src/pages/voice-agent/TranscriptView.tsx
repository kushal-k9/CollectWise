import { useEffect, useRef, type ReactNode } from "react";

import type { TranscriptEntry, TurnMetrics } from "@/hooks/voiceSessionReducer";
import { cn } from "@/utils/cn";
import { formatLatency } from "@/utils/dates";
import { humanize, toolActivityLabel } from "@/utils/labels";

function metricsLine(metrics: TurnMetrics): string {
  const stages: [string, number | null][] = [
    ["STT", metrics.sttMs],
    ["LLM", metrics.llmMs],
    ["tools", metrics.toolMs],
    ["TTS", metrics.ttsMs],
  ];
  const parts = stages.filter(([, ms]) => ms != null && ms > 0).map(([name, ms]) => `${name} ${formatLatency(ms)}`);
  const total = metrics.totalMs == null ? [] : [`${formatLatency(metrics.totalMs)} total`];
  return [...total, ...parts].join(" · ");
}

function SpeakerRow({ speaker, children }: { speaker: string; children: ReactNode }) {
  return (
    <li className="grid grid-cols-[5rem_1fr] gap-3 py-2">
      <span className="pt-px text-xs font-medium text-zinc-500">{speaker}</span>
      <div className="min-w-0 text-sm leading-relaxed text-zinc-900">{children}</div>
    </li>
  );
}

export function TranscriptView({ entries, className }: { entries: TranscriptEntry[]; className?: string }) {
  const endRef = useRef<HTMLLIElement>(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: "end" });
  }, [entries]);

  return (
    <ol aria-label="Call transcript" aria-live="polite" className={cn("flex flex-col", className)}>
      {entries.map((entry) => {
        if (entry.kind === "tool") {
          const failed = entry.status !== "success";
          return (
            <li key={entry.id} className="grid grid-cols-[5rem_1fr] gap-3 py-1">
              <span />
              <span className="text-xs text-zinc-500">
                {toolActivityLabel(entry.name)}
                {failed ? <span className="text-amber-700"> · {humanize(entry.status).toLowerCase()}</span> : null}
              </span>
            </li>
          );
        }
        if (entry.kind === "customer") {
          return (
            <SpeakerRow key={entry.id} speaker="Customer">
              {entry.pending ? <span className="text-zinc-400">Transcribing…</span> : entry.text}
            </SpeakerRow>
          );
        }
        return (
          <SpeakerRow key={entry.id} speaker="Agent">
            {entry.text}
            {entry.metrics || entry.fallbackVoice ? (
              <p className="mt-1 text-[11px] text-zinc-400 tabular-nums">
                {entry.fallbackVoice ? <span className="text-zinc-500">Browser voice (fallback)</span> : null}
                {entry.fallbackVoice && entry.metrics ? " · " : null}
                {entry.metrics ? metricsLine(entry.metrics) : null}
              </p>
            ) : null}
          </SpeakerRow>
        );
      })}
      <li ref={endRef} aria-hidden />
    </ol>
  );
}
