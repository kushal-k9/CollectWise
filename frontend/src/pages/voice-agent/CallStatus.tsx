import type { CallPhase } from "@/hooks/voiceSessionReducer";
import { cn } from "@/utils/cn";

interface PhaseStyle {
  label: string;
  dot: string;
  pulse?: boolean;
}

const PHASES: Record<CallPhase, PhaseStyle> = {
  idle: { label: "Not connected", dot: "bg-zinc-300" },
  connecting: { label: "Connecting", dot: "bg-zinc-400", pulse: true },
  listening: { label: "Listening", dot: "bg-green-600" },
  recording: { label: "Recording", dot: "bg-red-600", pulse: true },
  transcribing: { label: "Processing", dot: "bg-amber-500", pulse: true },
  thinking: { label: "Processing", dot: "bg-amber-500", pulse: true },
  speaking: { label: "Speaking", dot: "bg-zinc-900", pulse: true },
  ended: { label: "Call ended", dot: "bg-zinc-300" },
  error: { label: "Disconnected", dot: "bg-red-600" },
};

export function CallStatus({ phase }: { phase: CallPhase }) {
  const style = PHASES[phase];
  return (
    <span role="status" className="inline-flex items-center gap-1.5 text-[13px] font-medium text-zinc-800">
      <span aria-hidden className={cn("size-2 rounded-full", style.dot, style.pulse && "animate-pulse")} />
      {style.label}
    </span>
  );
}

const HINTS: Partial<Record<CallPhase, string>> = {
  connecting: "Connecting to the call…",
  listening: "Click the microphone and speak as the customer.",
  recording: "Recording. Click again to send.",
  transcribing: "Transcribing what was said…",
  thinking: "The agent is working on a reply…",
  speaking: "The agent is speaking.",
};

/** What the person at the keyboard should do next. */
export function CallHint({ phase }: { phase: CallPhase }) {
  return <p className="h-4 text-xs text-zinc-500">{HINTS[phase]}</p>;
}
