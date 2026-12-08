"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import {
  SUPPORT_CHAT_MAX_MESSAGE_LENGTH,
  SUPPORT_CHAT_MAX_USER_TURNS,
  type ChatActivity,
  type ChatErrorBody,
  type ChatErrorCode,
  type ChatHistoryResponse,
  type ChatLocale,
  type ChatSendRequest,
  type ChatStreamEvent,
} from "@/lib/support-chat/contract";

const ENDPOINT = "/api/support-chat";

/**
 * The conversation this browser is in, so a reload (or the floating widget
 * and `/support`) picks the same one back up. The server also remembers the
 * visitor's latest conversation by cookie; this key just makes the choice
 * explicit when there are several.
 */
const STORAGE_KEY = "zomo.supportChat.conversationId";

/**
 * Stored in place of an id after "New conversation": without it, the next
 * restore would ask for the visitor's latest conversation (the cookie
 * fallback) and bring back the one they just left.
 */
const FRESH_MARKER = "new";

export type ChatMessage = {
  /** Server id once known; a local id while a turn is in flight. */
  id: string;
  role: "user" | "assistant";
  content: string;
};

/** Contract codes plus the one failure the server cannot report: no response. */
export type SupportChatError = ChatErrorCode | "network";

export type SupportChatStatus = "idle" | "restoring" | "streaming";

const ERROR_CODES: ReadonlySet<string> = new Set<ChatErrorCode>([
  "invalid_request",
  "too_long",
  "rate_limited",
  "conversation_full",
  "not_found",
  "unavailable",
]);

function asErrorCode(value: unknown): ChatErrorCode | null {
  return typeof value === "string" && ERROR_CODES.has(value)
    ? (value as ChatErrorCode)
    : null;
}

/** For a non-streaming reply: the body's code, else one inferred from status. */
async function errorFromResponse(response: Response): Promise<ChatErrorCode> {
  try {
    const body = (await response.json()) as Partial<ChatErrorBody>;
    const code = asErrorCode(body?.error);
    if (code) return code;
  } catch {
    // Not JSON — fall through to the status.
  }
  if (response.status === 429) return "rate_limited";
  if (response.status === 404) return "not_found";
  if (response.status === 400) return "invalid_request";
  return "unavailable";
}

// `localStorage` throws (not returns null) with site data blocked.
function readStoredId(): string | null {
  try {
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

function writeStoredId(id: string | null): void {
  try {
    if (id) window.localStorage.setItem(STORAGE_KEY, id);
    else window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Storage unavailable: the cookie-based restore still works.
  }
}

let localIdCounter = 0;
function localId(prefix: string): string {
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}`;
}

/**
 * Splits an SSE byte stream into `ChatStreamEvent`s. Frames are
 * `data: <JSON>\n\n`; anything else (comments, keep-alives, a frame that does
 * not parse) is skipped rather than failing the turn.
 */
async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<ChatStreamEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";

  const parseFrame = (frame: string): ChatStreamEvent | null => {
    const data = frame
      .split("\n")
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).replace(/^ /, ""))
      .join("\n");
    if (!data) return null;
    try {
      const event = JSON.parse(data) as ChatStreamEvent;
      return typeof event?.type === "string" ? event : null;
    } catch {
      return null;
    }
  };

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true }).replace(/\r\n/g, "\n");

      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const event = parseFrame(buffer.slice(0, boundary));
        buffer = buffer.slice(boundary + 2);
        if (event) yield event;
        boundary = buffer.indexOf("\n\n");
      }
    }
    const tail = parseFrame(buffer);
    if (tail) yield tail;
  } finally {
    reader.releaseLock();
  }
}

/**
 * The chat's whole client state: restore, send with live streaming, reset.
 * Shared by the floating widget and the `/support` page.
 */
export function useSupportChat(locale: ChatLocale) {
  const [conversationId, setConversationIdState] = useState<string | null>(
    null,
  );
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [status, setStatus] = useState<SupportChatStatus>("restoring");
  const [activity, setActivity] = useState<ChatActivity | null>(null);
  const [error, setError] = useState<SupportChatError | null>(null);
  const [canContinue, setCanContinue] = useState(true);

  const abortRef = useRef<AbortController | null>(null);
  // Read inside `send` without making it depend on the state.
  const conversationIdRef = useRef<string | null>(null);
  const setConversationId = useCallback((id: string | null) => {
    conversationIdRef.current = id;
    setConversationIdState(id);
  }, []);

  // Restore once on mount.
  useEffect(() => {
    const controller = new AbortController();
    const stored = readStoredId();
    if (stored === FRESH_MARKER) {
      setStatus("idle");
      return;
    }
    const url = stored
      ? `${ENDPOINT}?conversationId=${encodeURIComponent(stored)}`
      : ENDPOINT;

    void (async () => {
      try {
        const response = await fetch(url, {
          signal: controller.signal,
          headers: { Accept: "application/json" },
        });
        if (!response.ok) {
          // A stored id the server no longer knows (or a backend that is down)
          // just means starting fresh; the error shows if they try to send.
          if (response.status === 404) writeStoredId(null);
          return;
        }
        const data = (await response.json()) as ChatHistoryResponse;
        const conversation = data?.conversation;
        if (!conversation) {
          writeStoredId(null);
          return;
        }
        setConversationId(conversation.id);
        writeStoredId(conversation.id);
        setMessages(
          conversation.messages.map(({ id, role, content }) => ({
            id,
            role,
            content,
          })),
        );
        setCanContinue(conversation.canContinue);
        if (!conversation.canContinue) setError("conversation_full");
      } catch {
        // Offline or aborted: start with an empty conversation.
      } finally {
        if (!controller.signal.aborted) setStatus("idle");
      }
    })();

    return () => controller.abort();
  }, [setConversationId]);

  // Abort an in-flight stream on unmount.
  useEffect(() => () => abortRef.current?.abort(), []);

  const reset = useCallback(() => {
    abortRef.current?.abort();
    abortRef.current = null;
    writeStoredId(FRESH_MARKER);
    setConversationId(null);
    setMessages([]);
    setActivity(null);
    setError(null);
    setCanContinue(true);
    setStatus("idle");
  }, [setConversationId]);

  const dismissError = useCallback(() => setError(null), []);

  /**
   * Sends one message. Resolves `false` when it was rejected before the server
   * accepted it, so the caller can put the text back in the input.
   */
  const send = useCallback(
    async (raw: string): Promise<boolean> => {
      const message = raw.trim();
      if (!message) return false;
      if (message.length > SUPPORT_CHAT_MAX_MESSAGE_LENGTH) {
        setError("too_long");
        return false;
      }

      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      const userId = localId("user");
      const assistantId = localId("assistant");
      setMessages((current) => [
        ...current,
        { id: userId, role: "user", content: message },
        { id: assistantId, role: "assistant", content: "" },
      ]);
      setError(null);
      setActivity(null);
      setStatus("streaming");

      const dropPending = (keepUser: boolean) =>
        setMessages((current) =>
          current.filter(
            (entry) =>
              !(entry.id === assistantId && entry.content === "") &&
              (keepUser || entry.id !== userId),
          ),
        );

      const fail = (code: SupportChatError, accepted: boolean) => {
        if (controller.signal.aborted) return;
        dropPending(accepted);
        setActivity(null);
        setError(code);
        setStatus("idle");
        if (code === "conversation_full") setCanContinue(false);
        if (code === "not_found") {
          writeStoredId(FRESH_MARKER);
          setConversationId(null);
          setCanContinue(false);
        }
      };

      const body: ChatSendRequest = {
        conversationId: conversationIdRef.current,
        message,
        locale,
      };

      let response: Response;
      try {
        response = await fetch(ENDPOINT, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
      } catch {
        fail("network", false);
        return false;
      }

      const isStream = response.headers
        .get("content-type")
        ?.includes("text/event-stream");
      if (!response.ok || !isStream || !response.body) {
        fail(
          response.ok ? "unavailable" : await errorFromResponse(response),
          false,
        );
        return false;
      }

      let accepted = false;
      let finished = false;
      try {
        for await (const event of readEvents(response.body)) {
          if (controller.signal.aborted) return accepted;
          switch (event.type) {
            case "meta":
              accepted = true;
              setConversationId(event.conversationId);
              writeStoredId(event.conversationId);
              setMessages((current) =>
                current.map((entry) =>
                  entry.id === userId
                    ? { ...entry, id: event.userMessageId }
                    : entry,
                ),
              );
              break;
            case "delta":
              accepted = true;
              setActivity(null);
              setMessages((current) =>
                current.map((entry) =>
                  entry.id === assistantId
                    ? { ...entry, content: entry.content + event.text }
                    : entry,
                ),
              );
              break;
            case "activity":
              setActivity(event.activity);
              break;
            case "done": {
              finished = true;
              const doneId = event.assistantMessageId;
              setMessages((current) =>
                current.map((entry) =>
                  entry.id === assistantId ? { ...entry, id: doneId } : entry,
                ),
              );
              break;
            }
            case "error":
              finished = true;
              fail(event.code, accepted);
              return accepted;
          }
        }
      } catch {
        if (controller.signal.aborted) return accepted;
        fail("network", accepted);
        return accepted;
      }

      if (controller.signal.aborted) return accepted;
      if (!finished) {
        // The stream closed without a `done` — the answer may be cut short.
        fail("unavailable", accepted);
        return accepted;
      }

      abortRef.current = null;
      setActivity(null);
      setStatus("idle");
      return true;
    },
    [locale, setConversationId],
  );

  const userTurns = messages.filter((entry) => entry.role === "user").length;

  return {
    conversationId,
    messages,
    status,
    activity,
    error,
    canContinue: canContinue && userTurns < SUPPORT_CHAT_MAX_USER_TURNS,
    send,
    reset,
    dismissError,
  };
}
