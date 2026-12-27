import { useCallback, useEffect, useReducer, useRef } from "react";

import { conversationsService, voiceSocketUrl } from "@/services/conversations";
import { errorMessage } from "@/services/http";
import type { CallOutcome, UUID, VoiceClientMessage } from "@/types/api";

import {
  baseMimeType,
  initialVoiceSessionState,
  isCallActive,
  parseServerMessage,
  pickRecordingMimeType,
  voiceSessionReducer,
  type VoiceSessionState,
} from "./voiceSessionReducer";

const DEFAULT_REPLY_MIME_TYPE = "audio/wav";

export interface VoiceSession {
  state: VoiceSessionState;
  start: (conversationId: UUID, ticket: string) => void;
  reconnect: () => Promise<void>;
  toggleRecording: () => void;
  sendText: (text: string) => void;
  /** Asks the server to end the call. Returns false when there is no open connection to ask over. */
  requestEnd: () => boolean;
  markEnded: (outcome: CallOutcome | null, summary: string | null) => void;
  dismissError: () => void;
  reset: () => void;
}

export function useVoiceSession(): VoiceSession {
  const [state, dispatch] = useReducer(voiceSessionReducer, initialVoiceSessionState);

  const phaseRef = useRef(state.phase);
  const conversationIdRef = useRef<UUID | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const nextAudioMimeTypeRef = useRef(DEFAULT_REPLY_MIME_TYPE);
  const replyTextByTurnRef = useRef(new Map<string, string>());

  useEffect(() => {
    phaseRef.current = state.phase;
  }, [state.phase]);

  const stopPlayback = useCallback(() => {
    const audio = audioRef.current;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audioRef.current = null;
    }
    if (audioUrlRef.current) {
      URL.revokeObjectURL(audioUrlRef.current);
      audioUrlRef.current = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }, []);

  const releaseMicrophone = useCallback(() => {
    const recorder = recorderRef.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      recorder.stop();
    }
    recorderRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const closeSocket = useCallback(() => {
    const socket = socketRef.current;
    socketRef.current = null;
    if (socket && socket.readyState <= WebSocket.OPEN) socket.close();
  }, []);

  const playReply = useCallback(
    (data: ArrayBuffer) => {
      stopPlayback();
      const url = URL.createObjectURL(new Blob([data], { type: nextAudioMimeTypeRef.current }));
      const audio = new Audio(url);
      audioRef.current = audio;
      audioUrlRef.current = url;

      const finish = () => {
        if (audioRef.current !== audio) return;
        stopPlayback();
        dispatch({ type: "playback_finished" });
      };
      audio.onended = finish;
      audio.onerror = finish;
      // Autoplay can be refused; the reply text is already on screen, so carry on.
      audio.play().catch(finish);
    },
    [stopPlayback],
  );

  const speakWithBrowserVoice = useCallback((text: string | undefined) => {
    if (!text || !("speechSynthesis" in window)) {
      dispatch({ type: "playback_finished" });
      return;
    }
    const utterance = new SpeechSynthesisUtterance(text);
    const finish = () => dispatch({ type: "playback_finished" });
    utterance.onend = finish;
    utterance.onerror = finish;
    window.speechSynthesis.speak(utterance);
  }, []);

  const openSocket = useCallback(
    (conversationId: UUID, ticket: string) => {
      const socket = new WebSocket(voiceSocketUrl(conversationId, ticket));
      socket.binaryType = "arraybuffer";
      socketRef.current = socket;

      // A socket replaced by a reconnect must not report into the new session.
      const isCurrent = () => socketRef.current === socket;

      socket.onopen = () => {
        if (isCurrent()) dispatch({ type: "socket_opened" });
      };

      socket.onmessage = (event: MessageEvent<string | ArrayBuffer>) => {
        if (!isCurrent()) return;
        if (typeof event.data !== "string") {
          playReply(event.data);
          return;
        }
        const message = parseServerMessage(event.data);
        if (!message) return;

        if (message.type === "agent_text") replyTextByTurnRef.current.set(message.turn_id, message.text);
        if (message.type === "audio") nextAudioMimeTypeRef.current = message.mime_type || DEFAULT_REPLY_MIME_TYPE;
        dispatch({ type: "server_message", message });
        if (message.type === "audio_unavailable") {
          speakWithBrowserVoice(replyTextByTurnRef.current.get(message.turn_id));
        }
      };

      socket.onclose = () => {
        if (!isCurrent()) return;
        socketRef.current = null;
        dispatch({ type: "socket_closed" });
      };
    },
    [playReply, speakWithBrowserVoice],
  );

  const send = useCallback((message: VoiceClientMessage): WebSocket | null => {
    const socket = socketRef.current;
    if (!socket || socket.readyState !== WebSocket.OPEN) return null;
    socket.send(JSON.stringify(message));
    return socket;
  }, []);

  const start = useCallback(
    (conversationId: UUID, ticket: string) => {
      conversationIdRef.current = conversationId;
      replyTextByTurnRef.current.clear();
      dispatch({ type: "connect" });
      openSocket(conversationId, ticket);
    },
    [openSocket],
  );

  const reconnect = useCallback(async () => {
    const conversationId = conversationIdRef.current;
    if (!conversationId) return;
    closeSocket();
    stopPlayback();
    dispatch({ type: "reconnect" });
    try {
      const { ticket } = await conversationsService.issueTicket(conversationId);
      openSocket(conversationId, ticket);
    } catch (error) {
      dispatch({ type: "failed", code: "reconnect_failed", message: errorMessage(error) });
    }
  }, [closeSocket, openSocket, stopPlayback]);

  const startRecording = useCallback(async () => {
    const mimeType =
      typeof MediaRecorder === "undefined"
        ? null
        : pickRecordingMimeType((candidate) => MediaRecorder.isTypeSupported(candidate));
    if (!mimeType || !navigator.mediaDevices) {
      dispatch({
        type: "notice",
        code: "recording_unsupported",
        message: "This browser cannot record audio. Type the customer's reply instead.",
      });
      return;
    }

    try {
      streamRef.current ??= await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch {
      dispatch({
        type: "notice",
        code: "microphone_unavailable",
        message: "Microphone access was blocked. Allow it in the browser settings, or type the reply instead.",
      });
      return;
    }
    // The call may have ended or moved on while the permission prompt was open.
    if (phaseRef.current !== "listening") return;

    const recorder = new MediaRecorder(streamRef.current, { mimeType });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => {
      if (event.data.size > 0) chunks.push(event.data);
    };
    recorder.onstop = async () => {
      recorderRef.current = null;
      const recording = await new Blob(chunks, { type: mimeType }).arrayBuffer();
      const turnId = crypto.randomUUID();
      // The header and its audio frame are sent back to back; nothing may be sent between them.
      const socket =
        recording.byteLength > 0 ? send({ type: "audio", turn_id: turnId, mime_type: baseMimeType(mimeType) }) : null;
      if (!socket) {
        dispatch({ type: "recording_cancelled" });
        return;
      }
      socket.send(recording);
      dispatch({ type: "audio_turn_sent", turnId });
    };
    recorderRef.current = recorder;
    recorder.start();
    dispatch({ type: "recording_started" });
  }, [send]);

  const toggleRecording = useCallback(() => {
    if (phaseRef.current === "recording") {
      recorderRef.current?.stop();
    } else if (phaseRef.current === "listening") {
      void startRecording();
    }
  }, [startRecording]);

  const sendText = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || phaseRef.current !== "listening") return;
      const turnId = crypto.randomUUID();
      if (send({ type: "text", turn_id: turnId, text: trimmed })) {
        dispatch({ type: "text_turn_sent", turnId, text: trimmed });
      }
    },
    [send],
  );

  const requestEnd = useCallback(() => send({ type: "stop" }) !== null, [send]);

  const markEnded = useCallback((outcome: CallOutcome | null, summary: string | null) => {
    dispatch({ type: "ended_locally", outcome, summary });
  }, []);

  const dismissError = useCallback(() => dispatch({ type: "error_dismissed" }), []);

  const teardown = useCallback(() => {
    closeSocket();
    releaseMicrophone();
    stopPlayback();
  }, [closeSocket, releaseMicrophone, stopPlayback]);

  const reset = useCallback(() => {
    teardown();
    conversationIdRef.current = null;
    dispatch({ type: "reset" });
  }, [teardown]);

  const active = isCallActive(state.phase);
  useEffect(() => {
    if (!active) releaseMicrophone();
  }, [active, releaseMicrophone]);

  useEffect(() => teardown, [teardown]);

  return { state, start, reconnect, toggleRecording, sendText, requestEnd, markEnded, dismissError, reset };
}
