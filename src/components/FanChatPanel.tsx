"use client";

import { useState } from "react";
import { Send, ShieldAlert } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";
import type { AuthUser, ChatMessage } from "@/lib/types";

interface FanChatPanelProps {
  matchId: string;
  messages: ChatMessage[];
  token: string | null;
  user: AuthUser | null;
  onRequireAuth: () => void;
  onMessagePosted: (msg: ChatMessage) => void;
}

export function FanChatPanel({
  matchId,
  messages,
  token,
  user,
  onRequireAuth,
  onMessagePosted,
}: FanChatPanelProps) {
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    const trimmed = text.trim();
    if (!trimmed) return;

    setSending(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/api/matches/${matchId}/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ text: trimmed }),
      });
      const data = (await res.json()) as {
        message?: ChatMessage;
        error?: string;
        reason?: string;
      };
      if (!res.ok || !data.message) {
        if (res.status === 422) {
          setError(
            data.reason
              ? `Blocked by moderation: ${data.reason}`
              : "Message blocked by AI moderation."
          );
        } else if (res.status === 429) {
          setError("Slow down — max 5 messages per 10 seconds.");
        } else {
          setError(data.error || "Could not send message.");
        }
        return;
      }

      onMessagePosted(data.message);
      setText("");
    } catch {
      setError("Network error while posting chat message.");
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="flex h-[460px] flex-col rounded-xl border border-line bg-card">
      <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
        <h2 className="text-sm font-semibold text-ink">Fan Chat</h2>
        <span className="text-[11px] text-muted">
          AI Moderated · 5 msgs / 10s
        </span>
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 space-y-2.5">
        {messages.length === 0 ? (
          <div className="py-12 text-center text-xs text-muted">
            No fan messages yet. Start the match banter.
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className="rounded-lg border border-line/70 bg-paper/70 px-3 py-2"
            >
              <div className="flex items-center justify-between gap-2 text-[11px]">
                <span className="font-semibold text-ink">{m.userName}</span>
                <time className="font-mono text-muted">
                  {new Date(m.createdAt).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}
                </time>
              </div>
              <p className="mt-0.5 text-sm text-ink break-words">{m.text}</p>
            </div>
          ))
        )}
      </div>

      <div className="border-t border-line p-3">
        {error && (
          <div
            role="alert"
            className="mb-2 flex items-start gap-1.5 rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1.5 text-xs text-wicket"
          >
            <ShieldAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        {user ? (
          <form onSubmit={(e) => void handleSubmit(e)} className="flex gap-2">
            <label htmlFor="fan-chat-input" className="sr-only">
              Chat message
            </label>
            <input
              id="fan-chat-input"
              type="text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={500}
              placeholder="Share a reaction to the match..."
              className="min-h-[42px] flex-1 rounded-lg border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted/70"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              className="inline-flex min-h-[42px] min-w-[44px] items-center justify-center gap-1.5 rounded-lg bg-pavilion px-3.5 text-xs font-semibold text-white hover:bg-pavilion/90 disabled:opacity-50"
            >
              <Send className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Send</span>
            </button>
          </form>
        ) : (
          <div className="flex items-center justify-between gap-2 text-xs text-muted">
            <span>Sign in to join the live fan chat.</span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="min-h-[38px] rounded-md bg-pavilion px-3 py-1.5 text-xs font-semibold text-white hover:bg-pavilion/90"
            >
              Sign in
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
