import { describe, expect, it } from "vitest";

import type { VoiceServerMessage } from "@/types/api";

import {
  baseMimeType,
  CONNECTION_LOST,
  initialVoiceSessionState,
  parseServerMessage,
  pickRecordingMimeType,
  voiceSessionReducer,
  type VoiceAction,
  type VoiceSessionState,
} from "./voiceSessionReducer";

function run(actions: VoiceAction[], from: VoiceSessionState = initialVoiceSessionState): VoiceSessionState {
  return actions.reduce(voiceSessionReducer, from);
}

function server(message: VoiceServerMessage): VoiceAction {
  return { type: "server_message", message };
}

const connected: VoiceAction[] = [{ type: "connect" }, { type: "socket_opened" }];

const greeting: VoiceAction[] = [
  server({ type: "agent_text", turn_id: "greeting", text: "Hello, this is the accounts team." }),
  server({ type: "audio", turn_id: "greeting", mime_type: "audio/wav" }),
];

describe("voiceSessionReducer", () => {
  it("moves from idle through connecting to listening", () => {
    expect(run([{ type: "connect" }]).phase).toBe("connecting");
    expect(run(connected).phase).toBe("listening");
  });

  it("ignores call events while idle", () => {
    const state = run([
      { type: "socket_opened" },
      { type: "recording_started" },
      server({ type: "state", value: "thinking" }),
    ]);
    expect(state).toEqual(initialVoiceSessionState);
  });

  it("plays the greeting and returns to listening when playback finishes", () => {
    const speaking = run([...connected, ...greeting]);
    expect(speaking.phase).toBe("speaking");
    expect(speaking.entries).toEqual([
      {
        kind: "assistant",
        id: "assistant-greeting",
        turnId: "greeting",
        text: "Hello, this is the accounts team.",
        metrics: null,
        fallbackVoice: false,
      },
    ]);
    expect(run([{ type: "playback_finished" }], speaking).phase).toBe("listening");
  });

  it("stays in speaking when the server reports listening before playback has finished", () => {
    const state = run([...connected, ...greeting, server({ type: "state", value: "listening" })]);
    expect(state.phase).toBe("speaking");
    expect(state.playing).toBe(true);
  });

  it("runs a full spoken turn", () => {
    const state = run([
      ...connected,
      { type: "recording_started" },
      { type: "audio_turn_sent", turnId: "t1" },
    ]);
    expect(state.phase).toBe("transcribing");
    expect(state.entries).toEqual([{ kind: "customer", id: "customer-t1", turnId: "t1", text: "", pending: true }]);

    const replied = run(
      [
        server({ type: "transcript", turn_id: "t1", text: "I can pay on Friday." }),
        server({ type: "state", value: "thinking" }),
        server({ type: "tool", name: "record_payment_promise", status: "success" }),
        server({ type: "agent_text", turn_id: "t1", text: "Thank you, I have noted Friday." }),
        server({ type: "state", value: "speaking" }),
        server({ type: "audio", turn_id: "t1", mime_type: "audio/wav" }),
        server({
          type: "metrics",
          turn_id: "t1",
          stt_ms: 310,
          llm_ms: 820,
          tool_ms: 45,
          tts_ms: 600,
          total_ms: 1775,
        }),
      ],
      state,
    );

    expect(replied.phase).toBe("speaking");
    expect(replied.entries.map((entry) => entry.kind)).toEqual(["customer", "tool", "assistant"]);
    expect(replied.entries[0]).toMatchObject({ text: "I can pay on Friday.", pending: false });
    expect(replied.entries[2]).toMatchObject({
      metrics: { sttMs: 310, llmMs: 820, toolMs: 45, ttsMs: 600, totalMs: 1775 },
    });
  });

  it("only starts recording while listening", () => {
    const speaking = run([...connected, ...greeting]);
    expect(run([{ type: "recording_started" }], speaking).phase).toBe("speaking");
    expect(run([...connected, { type: "recording_started" }]).phase).toBe("recording");
  });

  it("does not let a server state change interrupt a recording", () => {
    const state = run([...connected, { type: "recording_started" }, server({ type: "state", value: "listening" })]);
    expect(state.phase).toBe("recording");
  });

  it("returns to listening when a recording is discarded", () => {
    const state = run([...connected, { type: "recording_started" }, { type: "recording_cancelled" }]);
    expect(state.phase).toBe("listening");
    expect(state.entries).toHaveLength(0);
  });

  it("sends a typed turn straight to thinking", () => {
    const state = run([...connected, { type: "text_turn_sent", turnId: "t2", text: "Please call me back." }]);
    expect(state.phase).toBe("thinking");
    expect(state.entries[0]).toMatchObject({ kind: "customer", text: "Please call me back.", pending: false });
  });

  it("marks the reply when the browser voice is used instead of server audio", () => {
    const state = run([
      ...connected,
      server({ type: "agent_text", turn_id: "t1", text: "One moment." }),
      server({ type: "audio_unavailable", turn_id: "t1", reason: "tts_timeout" }),
    ]);
    expect(state.phase).toBe("speaking");
    expect(state.entries[0]).toMatchObject({ kind: "assistant", fallbackVoice: true });
  });

  it("does not duplicate a reply that is delivered twice", () => {
    const state = run([...connected, ...greeting, ...greeting]);
    expect(state.entries).toHaveLength(1);
  });

  it("recovers from a recoverable error and drops the turn that was not transcribed", () => {
    const state = run([
      ...connected,
      { type: "recording_started" },
      { type: "audio_turn_sent", turnId: "t1" },
      server({ type: "error", code: "stt_empty", message: "I could not hear that.", recoverable: true }),
    ]);
    expect(state.phase).toBe("listening");
    expect(state.entries).toHaveLength(0);
    expect(state.error).toEqual({ code: "stt_empty", message: "I could not hear that.", recoverable: true });
    expect(run([{ type: "error_dismissed" }], state).error).toBeNull();
  });

  it("stops on an unrecoverable error and ignores later call events", () => {
    const failed = run([
      ...connected,
      server({ type: "error", code: "llm_unavailable", message: "The call could not continue.", recoverable: false }),
    ]);
    expect(failed.phase).toBe("error");
    expect(run([{ type: "recording_started" }, server({ type: "state", value: "listening" })], failed)).toEqual(failed);
    expect(run([{ type: "error_dismissed" }], failed).error).not.toBeNull();
  });

  it("treats a dropped socket as an error that can be reconnected", () => {
    const dropped = run([...connected, ...greeting, { type: "socket_closed" }]);
    expect(dropped.phase).toBe("error");
    expect(dropped.error?.code).toBe(CONNECTION_LOST);

    const reconnecting = run([{ type: "reconnect" }], dropped);
    expect(reconnecting.phase).toBe("connecting");
    expect(reconnecting.error).toBeNull();
    expect(reconnecting.entries).toHaveLength(1);
  });

  it("ends with the outcome and summary and ignores the socket closing afterwards", () => {
    const ended = run([
      ...connected,
      server({ type: "ended", outcome: "payment_promised", summary: "Customer will pay on Friday." }),
      { type: "socket_closed" },
    ]);
    expect(ended.phase).toBe("ended");
    expect(ended.outcome).toBe("payment_promised");
    expect(ended.summary).toBe("Customer will pay on Friday.");
    expect(ended.error).toBeNull();
  });

  it("starts a new call with a clean transcript", () => {
    const ended = run([...connected, ...greeting, server({ type: "ended", outcome: null, summary: null })]);
    const next = run([{ type: "connect" }], ended);
    expect(next).toEqual({ ...initialVoiceSessionState, phase: "connecting" });
  });

  it("shows a local notice without ending the call", () => {
    const state = run([
      ...connected,
      { type: "recording_started" },
      { type: "notice", code: "microphone_unavailable", message: "Microphone access was blocked." },
    ]);
    expect(state.phase).toBe("listening");
    expect(state.error?.recoverable).toBe(true);
  });
});

describe("parseServerMessage", () => {
  it("accepts known message types", () => {
    expect(parseServerMessage('{"type":"state","value":"thinking"}')).toEqual({ type: "state", value: "thinking" });
  });

  it("rejects malformed and unknown frames", () => {
    expect(parseServerMessage("not json")).toBeNull();
    expect(parseServerMessage("42")).toBeNull();
    expect(parseServerMessage('{"type":"something_new"}')).toBeNull();
  });
});

describe("recording mime types", () => {
  it("picks the first supported type in preference order", () => {
    expect(pickRecordingMimeType(() => true)).toBe("audio/webm;codecs=opus");
    expect(pickRecordingMimeType((type) => type === "audio/mp4")).toBe("audio/mp4");
    expect(pickRecordingMimeType(() => false)).toBeNull();
  });

  it("strips codec parameters for the wire format", () => {
    expect(baseMimeType("audio/webm;codecs=opus")).toBe("audio/webm");
    expect(baseMimeType("audio/mp4")).toBe("audio/mp4");
  });
});
