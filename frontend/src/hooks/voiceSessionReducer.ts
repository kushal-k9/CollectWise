import type { CallOutcome, VoiceServerMessage } from "@/types/api";

export type CallPhase =
  | "idle"
  | "connecting"
  | "listening"
  | "recording"
  | "transcribing"
  | "thinking"
  | "speaking"
  | "ended"
  | "error";

export interface TurnMetrics {
  sttMs: number | null;
  llmMs: number | null;
  toolMs: number | null;
  ttsMs: number | null;
  totalMs: number | null;
}

export type TranscriptEntry =
  | { kind: "customer"; id: string; turnId: string; text: string; pending: boolean }
  | {
      kind: "assistant";
      id: string;
      turnId: string;
      text: string;
      metrics: TurnMetrics | null;
      fallbackVoice: boolean;
    }
  | { kind: "tool"; id: string; name: string; status: string };

export interface CallError {
  code: string;
  message: string;
  recoverable: boolean;
}

export interface VoiceSessionState {
  phase: CallPhase;
  entries: TranscriptEntry[];
  /** Reply audio (or the fallback voice) is still playing on this device. */
  playing: boolean;
  error: CallError | null;
  outcome: CallOutcome | null;
  summary: string | null;
}

export type VoiceAction =
  | { type: "connect" }
  | { type: "reconnect" }
  | { type: "socket_opened" }
  | { type: "socket_closed" }
  | { type: "recording_started" }
  | { type: "recording_cancelled" }
  | { type: "audio_turn_sent"; turnId: string }
  | { type: "text_turn_sent"; turnId: string; text: string }
  | { type: "playback_finished" }
  | { type: "server_message"; message: VoiceServerMessage }
  | { type: "notice"; code: string; message: string }
  | { type: "failed"; code: string; message: string }
  | { type: "error_dismissed" }
  | { type: "ended_locally"; outcome: CallOutcome | null; summary: string | null }
  | { type: "reset" };

export const CONNECTION_LOST = "connection_lost";

export const initialVoiceSessionState: VoiceSessionState = {
  phase: "idle",
  entries: [],
  playing: false,
  error: null,
  outcome: null,
  summary: null,
};

const INACTIVE_PHASES: readonly CallPhase[] = ["idle", "ended", "error"];

export function isCallActive(phase: CallPhase): boolean {
  return !INACTIVE_PHASES.includes(phase);
}

function withoutPendingTurns(entries: TranscriptEntry[]): TranscriptEntry[] {
  return entries.filter((entry) => !(entry.kind === "customer" && entry.pending));
}

function upsertCustomerTurn(entries: TranscriptEntry[], turnId: string, text: string): TranscriptEntry[] {
  const exists = entries.some((entry) => entry.kind === "customer" && entry.turnId === turnId);
  if (!exists) {
    return [...entries, { kind: "customer", id: `customer-${turnId}`, turnId, text, pending: false }];
  }
  return entries.map((entry) =>
    entry.kind === "customer" && entry.turnId === turnId ? { ...entry, text, pending: false } : entry,
  );
}

// A turn replayed after a reconnect arrives with the same turn_id, so replies are
// keyed by it instead of being appended twice.
function upsertAssistantTurn(entries: TranscriptEntry[], turnId: string, text: string): TranscriptEntry[] {
  const exists = entries.some((entry) => entry.kind === "assistant" && entry.turnId === turnId);
  if (!exists) {
    return [
      ...entries,
      { kind: "assistant", id: `assistant-${turnId}`, turnId, text, metrics: null, fallbackVoice: false },
    ];
  }
  return entries.map((entry) => (entry.kind === "assistant" && entry.turnId === turnId ? { ...entry, text } : entry));
}

function patchAssistantTurn(
  entries: TranscriptEntry[],
  turnId: string,
  patch: { metrics?: TurnMetrics; fallbackVoice?: boolean },
): TranscriptEntry[] {
  return entries.map((entry) =>
    entry.kind === "assistant" && entry.turnId === turnId ? { ...entry, ...patch } : entry,
  );
}

function applyServerMessage(state: VoiceSessionState, message: VoiceServerMessage): VoiceSessionState {
  switch (message.type) {
    case "state": {
      if (message.value === "ended") return { ...state, phase: "ended" };
      // The server moves on as soon as it has sent the audio; the browser is still
      // playing it. Local recording and playback take precedence over its view.
      if (state.phase === "recording") return state;
      if (message.value === "listening" && state.playing) return state;
      return { ...state, phase: message.value };
    }
    case "transcript":
      return { ...state, entries: upsertCustomerTurn(state.entries, message.turn_id, message.text) };
    case "tool":
      return {
        ...state,
        entries: [
          ...state.entries,
          { kind: "tool", id: `tool-${state.entries.length}`, name: message.name, status: message.status },
        ],
      };
    case "agent_text":
      return { ...state, entries: upsertAssistantTurn(state.entries, message.turn_id, message.text) };
    case "audio":
      return { ...state, phase: "speaking", playing: true };
    case "audio_unavailable":
      return {
        ...state,
        phase: "speaking",
        playing: true,
        entries: patchAssistantTurn(state.entries, message.turn_id, { fallbackVoice: true }),
      };
    case "metrics":
      return {
        ...state,
        entries: patchAssistantTurn(state.entries, message.turn_id, {
          metrics: {
            sttMs: message.stt_ms,
            llmMs: message.llm_ms,
            toolMs: message.tool_ms,
            ttsMs: message.tts_ms,
            totalMs: message.total_ms,
          },
        }),
      };
    case "error": {
      const error: CallError = { code: message.code, message: message.message, recoverable: message.recoverable };
      if (!message.recoverable) return { ...state, phase: "error", playing: false, error };
      const waitingOnTurn = state.phase === "transcribing" || state.phase === "thinking";
      return {
        ...state,
        phase: waitingOnTurn ? "listening" : state.phase,
        entries: withoutPendingTurns(state.entries),
        error,
      };
    }
    case "ended":
      return { ...state, phase: "ended", outcome: message.outcome, summary: message.summary };
  }
}

export function voiceSessionReducer(state: VoiceSessionState, action: VoiceAction): VoiceSessionState {
  switch (action.type) {
    case "connect":
      return isCallActive(state.phase) ? state : { ...initialVoiceSessionState, phase: "connecting" };
    case "reconnect":
      if (state.phase !== "error") return state;
      return {
        ...state,
        phase: "connecting",
        playing: false,
        error: null,
        entries: withoutPendingTurns(state.entries),
      };
    case "reset":
      return initialVoiceSessionState;
    case "ended_locally":
      if (state.phase === "idle") return state;
      return { ...state, phase: "ended", playing: false, outcome: action.outcome, summary: action.summary };
    case "failed":
      if (state.phase === "ended") return state;
      return {
        ...state,
        phase: "error",
        playing: false,
        error: { code: action.code, message: action.message, recoverable: false },
      };
    case "error_dismissed":
      return state.phase === "error" ? state : { ...state, error: null };
    case "playback_finished":
      return { ...state, playing: false, phase: state.phase === "speaking" ? "listening" : state.phase };
  }

  if (!isCallActive(state.phase)) return state;

  switch (action.type) {
    case "socket_opened":
      return state.phase === "connecting" ? { ...state, phase: "listening" } : state;
    case "socket_closed":
      return {
        ...state,
        phase: "error",
        playing: false,
        error: { code: CONNECTION_LOST, message: "The connection to the call was lost.", recoverable: false },
      };
    case "recording_started":
      return state.phase === "listening" ? { ...state, phase: "recording", error: null } : state;
    case "recording_cancelled":
      return state.phase === "recording" ? { ...state, phase: "listening" } : state;
    case "audio_turn_sent":
      if (state.phase !== "recording") return state;
      return {
        ...state,
        phase: "transcribing",
        entries: [
          ...state.entries,
          { kind: "customer", id: `customer-${action.turnId}`, turnId: action.turnId, text: "", pending: true },
        ],
      };
    case "text_turn_sent":
      if (state.phase !== "listening") return state;
      return {
        ...state,
        phase: "thinking",
        error: null,
        entries: upsertCustomerTurn(state.entries, action.turnId, action.text),
      };
    case "notice":
      return {
        ...state,
        phase: state.phase === "recording" ? "listening" : state.phase,
        error: { code: action.code, message: action.message, recoverable: true },
      };
    case "server_message":
      return applyServerMessage(state, action.message);
  }
}

const SERVER_MESSAGE_TYPES: ReadonlySet<string> = new Set<VoiceServerMessage["type"]>([
  "state",
  "transcript",
  "tool",
  "agent_text",
  "audio",
  "audio_unavailable",
  "metrics",
  "error",
  "ended",
]);

/** Returns null for frames that are not a known JSON message, so they can be ignored safely. */
export function parseServerMessage(raw: string): VoiceServerMessage | null {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof parsed !== "object" || parsed === null) return null;
  const type = (parsed as { type?: unknown }).type;
  if (typeof type !== "string" || !SERVER_MESSAGE_TYPES.has(type)) return null;
  return parsed as VoiceServerMessage;
}

const RECORDING_MIME_TYPES = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4"] as const;

export function pickRecordingMimeType(isTypeSupported: (mimeType: string) => boolean): string | null {
  return RECORDING_MIME_TYPES.find((mimeType) => isTypeSupported(mimeType)) ?? null;
}

/** "audio/webm;codecs=opus" -> "audio/webm" */
export function baseMimeType(mimeType: string): string {
  return (mimeType.split(";")[0] ?? mimeType).trim();
}
