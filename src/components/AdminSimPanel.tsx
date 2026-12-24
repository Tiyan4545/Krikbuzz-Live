"use client";

import { useState } from "react";
import { Play, RotateCcw, Shield } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";
import type { ExtraType } from "@/lib/types";

interface AdminSimPanelProps {
  matchId: string;
  token: string;
}

export function AdminSimPanel({ matchId, token }: AdminSimPanelProps) {
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);

  async function triggerBall(payload: {
    runs?: number;
    isWicket?: boolean;
    extraType?: ExtraType;
    reset?: boolean;
  }) {
    setBusy(true);
    setStatus(null);
    try {
      const res = await fetch(
        `${getApiBase()}/api/matches/${matchId}/simulate`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify(payload),
        }
      );
      const data = (await res.json()) as {
        ball?: { seq: number; displayOver: string };
        error?: string;
      };
      if (!res.ok) {
        setStatus(data.error || "Simulation failed");
        return;
      }
      setStatus(
        `Emitted ball #${data.ball?.seq} (${data.ball?.displayOver} ov)`
      );
    } catch {
      setStatus("Network error triggering delivery.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="rounded-xl border border-amber-200 bg-amber-50/60 p-3.5 space-y-2.5">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900">
          <Shield className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Admin Match Control</span>
        </div>
        <button
          type="button"
          disabled={busy}
          onClick={() => void triggerBall({ reset: true })}
          className="inline-flex items-center gap-1 rounded border border-amber-300 bg-white px-2 py-1 text-[11px] font-medium text-amber-900 hover:bg-amber-100"
        >
          <RotateCcw className="h-3 w-3" aria-hidden="true" />
          <span>New Cycle</span>
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        <button
          type="button"
          disabled={busy}
          onClick={() => void triggerBall({})}
          className="inline-flex min-h-[34px] items-center gap-1 rounded-md bg-pavilion px-2.5 py-1 text-xs font-semibold text-white hover:bg-pavilion/90"
        >
          <Play className="h-3 w-3" aria-hidden="true" />
          <span>Auto Ball</span>
        </button>
        {[0, 1, 4, 6].map((r) => (
          <button
            key={r}
            type="button"
            disabled={busy}
            onClick={() => void triggerBall({ runs: r })}
            className="min-h-[34px] rounded-md border border-line bg-white px-2.5 py-1 font-mono text-xs font-semibold text-ink hover:bg-paper"
          >
            {r}
          </button>
        ))}
        <button
          type="button"
          disabled={busy}
          onClick={() => void triggerBall({ isWicket: true })}
          className="min-h-[34px] rounded-md bg-wicket px-2.5 py-1 text-xs font-semibold text-white hover:bg-wicket/90"
        >
          Wicket
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void triggerBall({ extraType: "wide", runs: 1 })}
          className="min-h-[34px] rounded-md border border-line bg-white px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper"
        >
          Wide
        </button>
      </div>

      {status && (
        <p role="status" className="text-[11px] font-mono text-amber-950">
          {status}
        </p>
      )}
    </section>
  );
}
