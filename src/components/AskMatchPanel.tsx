"use client";

import { useEffect, useRef, useState } from "react";
import { Mic, MicOff, Send, Volume2, VolumeX } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";

interface AskMatchPanelProps {
  matchId: string;
}

interface QaItem {
  id: string;
  question: string;
  answer: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  onresult: ((ev: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

const SUGGESTIONS = [
  "Who is the top scorer?",
  "Who has taken the most wickets?",
  "What is the current run rate?",
  "What is the weather at the stadium?",
];

export function AskMatchPanel({ matchId }: AskMatchPanelProps) {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<QaItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [listening, setListening] = useState(false);
  const [speakReplies, setSpeakReplies] = useState(false);
  const [voiceSupported, setVoiceSupported] = useState(false);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);

  useEffect(() => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    setVoiceSupported(Boolean(win.SpeechRecognition || win.webkitSpeechRecognition));
    return () => {
      recognitionRef.current?.stop();
    };
  }, []);

  async function submitQuestion(rawQuestion: string) {
    const q = rawQuestion.trim();
    if (!q || loading) return;

    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/api/matches/${matchId}/ask`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: q }),
      });
      const data = (await res.json()) as { answer?: string; error?: string };
      if (!res.ok || !data.answer) {
        setError(data.error || "Could not get an answer right now.");
        return;
      }

      const item: QaItem = {
        id: `${Date.now()}`,
        question: q,
        answer: data.answer,
      };
      setHistory((prev) => [item, ...prev]);
      setQuestion("");

      if (speakReplies && typeof window !== "undefined" && "speechSynthesis" in window) {
        window.speechSynthesis.cancel();
        const utter = new SpeechSynthesisUtterance(data.answer);
        utter.rate = 1.02;
        window.speechSynthesis.speak(utter);
      }
    } catch {
      setError("Network error contacting match analyst.");
    } finally {
      setLoading(false);
    }
  }

  function toggleVoiceInput() {
    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionLike;
      webkitSpeechRecognition?: new () => SpeechRecognitionLike;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setError("Voice input is not supported in this browser.");
      return;
    }

    const rec = new Ctor();
    rec.lang = "en-IN";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (ev) => {
      const transcript = ev.results[0]?.[0]?.transcript || "";
      if (transcript) {
        setQuestion(transcript);
        void submitQuestion(transcript);
      }
    };
    rec.onerror = () => {
      setListening(false);
      setError("Could not capture microphone audio.");
    };
    rec.onend = () => setListening(false);
    recognitionRef.current = rec;
    setError(null);
    setListening(true);
    rec.start();
  }

  return (
    <section className="flex flex-col rounded-xl border border-line bg-card p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-ink">Ask the Match</h2>
          <p className="text-xs text-muted">
            Grounded strictly in recorded balls &amp; scorecards
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSpeakReplies((v) => !v)}
          aria-pressed={speakReplies}
          title="Read AI answers aloud"
          className={`inline-flex min-h-[34px] items-center gap-1 rounded-md border px-2 py-1 text-xs font-medium ${
            speakReplies
              ? "border-turf bg-emerald-50 text-turf"
              : "border-line bg-paper text-muted hover:text-ink"
          }`}
        >
          {speakReplies ? (
            <Volume2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <VolumeX className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Voice</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            onClick={() => void submitQuestion(s)}
            className="rounded-full border border-line bg-paper px-2.5 py-1 text-[11px] font-medium text-ink hover:border-turf hover:bg-emerald-50/40"
          >
            {s}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submitQuestion(question);
        }}
        className="flex gap-2"
      >
        <label htmlFor="ask-match-input" className="sr-only">
          Ask a question about the match
        </label>
        <input
          id="ask-match-input"
          type="text"
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          placeholder="Ask about top scorer, run rate, wickets..."
          className="min-h-[42px] flex-1 rounded-lg border border-line bg-paper px-3 text-sm text-ink placeholder:text-muted/70"
        />

        <button
          type="button"
          onClick={toggleVoiceInput}
          aria-pressed={listening}
          aria-label={listening ? "Stop voice question" : "Ask by voice"}
          title={
            voiceSupported
              ? "Ask using your microphone"
              : "Voice recognition unavailable in this browser"
          }
          className={`inline-flex min-h-[42px] min-w-[42px] items-center justify-center rounded-lg border transition-colors ${
            listening
              ? "border-wicket bg-wicket text-white"
              : "border-line bg-paper text-ink hover:bg-paper/70"
          }`}
        >
          {listening ? (
            <MicOff className="h-4 w-4" aria-hidden="true" />
          ) : (
            <Mic className="h-4 w-4" aria-hidden="true" />
          )}
        </button>

        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="inline-flex min-h-[42px] min-w-[44px] items-center justify-center gap-1 rounded-lg bg-turf px-3.5 text-xs font-semibold text-white hover:bg-turf/90 disabled:opacity-50"
        >
          <Send className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{loading ? "..." : "Ask"}</span>
        </button>
      </form>

      {error && (
        <p role="alert" className="text-xs font-medium text-wicket">
          {error}
        </p>
      )}

      <div className="max-h-[260px] overflow-y-auto space-y-2.5 pt-1">
        {history.length === 0 ? (
          <p className="py-4 text-center text-xs text-muted">
            Ask any stat question or try the mic button for voice Q&amp;A.
          </p>
        ) : (
          history.map((item) => (
            <article
              key={item.id}
              className="rounded-lg border border-line bg-paper/70 p-3 text-xs space-y-1"
            >
              <p className="font-semibold text-ink">Q: {item.question}</p>
              <p className="text-sm leading-snug text-ink">{item.answer}</p>
            </article>
          ))
        )}
      </div>
    </section>
  );
}
