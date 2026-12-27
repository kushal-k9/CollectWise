import { Mic, PhoneOff, Send, Square, X } from "lucide-react";
import { useState, type FormEvent } from "react";
import { Link } from "react-router-dom";

import { StatusBadge } from "@/components/common/StatusBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useCallTimer } from "@/hooks/useCallTimer";
import type { VoiceSession } from "@/hooks/useVoiceSession";
import { CONNECTION_LOST, isCallActive } from "@/hooks/voiceSessionReducer";
import type { Conversation } from "@/types/api";
import { cn } from "@/utils/cn";
import { formatClock } from "@/utils/dates";

import { CallHint, CallStatus } from "./CallStatus";
import { TranscriptView } from "./TranscriptView";

interface CallScreenProps {
  conversation: Conversation;
  startedAt: number;
  voice: VoiceSession;
  onEnd: () => void;
  isEnding: boolean;
  onNewCall: () => void;
}

export function CallScreen({ conversation, startedAt, voice, onEnd, isEnding, onNewCall }: CallScreenProps) {
  const { state } = voice;
  const active = isCallActive(state.phase);
  const elapsed = useCallTimer(startedAt, active);

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1 border-b border-zinc-200 px-5 py-3">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-zinc-900">{conversation.customer_name}</p>
          <p className="text-xs text-zinc-500">
            {conversation.invoice_number ? `Invoice ${conversation.invoice_number}` : "All overdue invoices"}
          </p>
        </div>
        <div className="flex items-center gap-4">
          <CallStatus phase={state.phase} />
          <span aria-label="Call duration" className="font-mono text-[13px] text-zinc-600 tabular-nums">
            {formatClock(elapsed)}
          </span>
        </div>
      </div>

      {state.error ? <ErrorBanner voice={voice} onEnd={onEnd} isEnding={isEnding} /> : null}

      <div className="min-h-0 flex-1 overflow-y-auto px-5 py-3">
        {state.entries.length === 0 ? (
          <p className="py-8 text-center text-[13px] text-zinc-500">
            {state.phase === "connecting" ? "Connecting…" : "The transcript will appear here."}
          </p>
        ) : (
          <TranscriptView entries={state.entries} />
        )}
      </div>

      {state.phase === "ended" ? (
        <CallSummary voice={voice} conversation={conversation} onNewCall={onNewCall} />
      ) : (
        <CallControls voice={voice} onEnd={onEnd} isEnding={isEnding} />
      )}
    </div>
  );
}

function ErrorBanner({ voice, onEnd, isEnding }: { voice: VoiceSession; onEnd: () => void; isEnding: boolean }) {
  const { error, phase } = voice.state;
  if (!error) return null;
  const stopped = phase === "error";
  const canReconnect = stopped && (error.code === CONNECTION_LOST || error.code === "reconnect_failed");

  return (
    <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border-b border-red-200 bg-red-50 px-5 py-2.5">
      <p className="text-[13px] text-red-800">{error.message}</p>
      <div className="flex items-center gap-2">
        {canReconnect ? (
          <Button size="sm" onClick={() => void voice.reconnect()}>
            Reconnect
          </Button>
        ) : null}
        {stopped ? (
          <Button size="sm" variant="danger" onClick={onEnd} disabled={isEnding}>
            End call
          </Button>
        ) : (
          <Button size="sm" variant="ghost" className="w-7 px-0" aria-label="Dismiss" onClick={voice.dismissError}>
            <X />
          </Button>
        )}
      </div>
    </div>
  );
}

function CallControls({ voice, onEnd, isEnding }: { voice: VoiceSession; onEnd: () => void; isEnding: boolean }) {
  const { phase } = voice.state;
  const [draft, setDraft] = useState("");
  const recording = phase === "recording";
  const canSpeak = phase === "listening" || recording;
  const canType = phase === "listening";

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!canType || !draft.trim()) return;
    voice.sendText(draft);
    setDraft("");
  };

  return (
    <div className="border-t border-zinc-200 px-5 py-4">
      <div className="flex flex-col items-center gap-2">
        <button
          type="button"
          onClick={voice.toggleRecording}
          disabled={!canSpeak}
          aria-pressed={recording}
          aria-label={recording ? "Stop recording and send" : "Start recording"}
          className={cn(
            "flex size-14 items-center justify-center rounded-full text-white transition-colors disabled:bg-zinc-200 disabled:text-zinc-400",
            recording ? "bg-red-600 hover:bg-red-700" : "bg-accent hover:bg-accent-hover",
          )}
        >
          {recording ? <Square className="size-5" fill="currentColor" /> : <Mic className="size-6" />}
        </button>
        <CallHint phase={phase} />
      </div>

      <div className="mt-3 flex items-center gap-2">
        <form onSubmit={submit} className="flex flex-1 items-center gap-2">
          <Input
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            disabled={!canType}
            placeholder="Or type what the customer says"
            aria-label="Type what the customer says"
          />
          <Button type="submit" disabled={!canType || !draft.trim()}>
            <Send />
            Send
          </Button>
        </form>
        <Button variant="danger" onClick={onEnd} disabled={isEnding}>
          <PhoneOff />
          {isEnding ? "Ending…" : "End call"}
        </Button>
      </div>
    </div>
  );
}

function CallSummary({
  voice,
  conversation,
  onNewCall,
}: {
  voice: VoiceSession;
  conversation: Conversation;
  onNewCall: () => void;
}) {
  const { outcome, summary } = voice.state;
  return (
    <div className="border-t border-zinc-200 bg-zinc-50 px-5 py-4">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-[13px] font-semibold text-zinc-900">Call ended</h3>
        {outcome ? <StatusBadge type="outcome" status={outcome} /> : null}
      </div>
      <p className="mt-1.5 max-w-prose text-[13px] leading-relaxed text-zinc-700">
        {summary ?? "No summary was recorded for this call."}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button asChild>
          <Link to={`/calls/${conversation.id}`}>Open call record</Link>
        </Button>
        <Button variant="primary" onClick={onNewCall}>
          New call
        </Button>
      </div>
    </div>
  );
}
