"use client";

import { useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";
import type { AuthUser } from "@/lib/types";

interface AuthDialogProps {
  open: boolean;
  onClose: () => void;
  onSuccess: (auth: { token: string; user: AuthUser }) => void;
}

export function AuthDialog({ open, onClose, onSuccess }: AuthDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const [mode, setMode] = useState<"login" | "signup">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const el = dialogRef.current;
    if (!el) return;
    if (open && !el.open) {
      el.showModal();
    } else if (!open && el.open) {
      el.close();
    }
  }, [open]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      const endpoint =
        mode === "login" ? "/api/auth/login" : "/api/auth/signup";
      const payload =
        mode === "login" ? { email, password } : { email, password, name };
      const res = await fetch(`${getApiBase()}${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        token?: string;
        user?: AuthUser;
        error?: string;
      };
      if (!res.ok || !data.token || !data.user) {
        setError(data.error || "Authentication failed");
        return;
      }
      onSuccess({ token: data.token, user: data.user });
      onClose();
    } catch {
      setError("Network error during authentication.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <dialog
      ref={dialogRef}
      onCancel={onClose}
      aria-labelledby="auth-dialog-title"
      className="w-[calc(100%-2rem)] max-w-md rounded-2xl border border-line bg-card p-5 text-ink shadow-xl"
    >
      <div className="flex items-center justify-between border-b border-line pb-3">
        <h2 id="auth-dialog-title" className="text-base font-bold text-ink">
          {mode === "login" ? "Sign in to Krikbuzz Live" : "Create Fan Account"}
        </h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close sign in dialog"
          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-muted hover:bg-paper hover:text-ink"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="mt-3 flex gap-2 rounded-lg bg-paper p-1">
        <button
          type="button"
          onClick={() => {
            setMode("login");
            setError(null);
          }}
          className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
            mode === "login"
              ? "bg-card text-ink shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          Log in
        </button>
        <button
          type="button"
          onClick={() => {
            setMode("signup");
            setError(null);
          }}
          className={`flex-1 rounded-md py-1.5 text-xs font-semibold transition-colors ${
            mode === "signup"
              ? "bg-card text-ink shadow-sm"
              : "text-muted hover:text-ink"
          }`}
        >
          Sign up
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="mt-4 space-y-3">
        {mode === "signup" && (
          <div>
            <label
              htmlFor="auth-name"
              className="block text-xs font-medium text-ink"
            >
              Display Name
            </label>
            <input
              id="auth-name"
              type="text"
              required
              autoComplete="name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Aarav Sharma"
              className="mt-1 min-h-[42px] w-full rounded-lg border border-line bg-paper px-3 text-sm text-ink"
            />
          </div>
        )}

        <div>
          <label
            htmlFor="auth-email"
            className="block text-xs font-medium text-ink"
          >
            Email
          </label>
          <input
            id="auth-email"
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="fan@example.com"
            className="mt-1 min-h-[42px] w-full rounded-lg border border-line bg-paper px-3 text-sm text-ink"
          />
        </div>

        <div>
          <label
            htmlFor="auth-password"
            className="block text-xs font-medium text-ink"
          >
            Password
          </label>
          <input
            id="auth-password"
            type="password"
            required
            minLength={6}
            autoComplete={mode === "login" ? "current-password" : "new-password"}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="At least 6 characters"
            className="mt-1 min-h-[42px] w-full rounded-lg border border-line bg-paper px-3 text-sm text-ink"
          />
        </div>

        {error && (
          <p role="alert" className="text-xs font-medium text-wicket">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={loading}
          className="min-h-[44px] w-full rounded-lg bg-turf text-sm font-semibold text-white hover:bg-turf/90 disabled:opacity-50"
        >
          {loading
            ? "Please wait..."
            : mode === "login"
              ? "Log in"
              : "Create Fan Account"}
        </button>
      </form>
    </dialog>
  );
}
