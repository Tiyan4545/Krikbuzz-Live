"use client";

import { useState } from "react";
import { Lock, Trophy } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";
import type {
  AuthUser,
  LeaderboardEntry,
  MatchScorecard,
  PredictionBucket,
  PredictionRecord,
} from "@/lib/types";

interface PredictionsPanelProps {
  matchId: string;
  scorecard: MatchScorecard | null;
  leaderboard: LeaderboardEntry[];
  myPredictions: PredictionRecord[];
  token: string | null;
  user: AuthUser | null;
  onRequireAuth: () => void;
  onPredictionSubmitted: (pred: PredictionRecord) => void;
}

const BUCKETS: Array<{ value: PredictionBucket; label: string; hint: string }> = [
  { value: "0-5", label: "0–5 runs", hint: "Tight over" },
  { value: "6-10", label: "6–10 runs", hint: "Steady" },
  { value: "11+", label: "11+ runs", hint: "Big over" },
];

export function PredictionsPanel({
  matchId,
  scorecard,
  leaderboard,
  myPredictions,
  token,
  user,
  onRequireAuth,
  onPredictionSubmitted,
}: PredictionsPanelProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  const targetOver = scorecard?.nextOverToPredict;
  const alreadyPredicted = targetOver
    ? myPredictions.find(
        (p) => p.innings === targetOver.innings && p.overNum === targetOver.over
      )
    : undefined;

  async function handlePredict(bucket: PredictionBucket) {
    if (!token || !user) {
      onRequireAuth();
      return;
    }
    if (!targetOver || targetOver.locked) return;

    setSubmitting(true);
    setError(null);
    setSuccessMsg(null);
    try {
      const res = await fetch(`${getApiBase()}/api/matches/${matchId}/predictions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          innings: targetOver.innings,
          over: targetOver.over,
          bucket,
        }),
      });
      const data = (await res.json()) as {
        prediction?: {
          id: string;
          matchId: string;
          innings: number;
          over: number;
          bucket: PredictionBucket;
          points: number | null;
          createdAt: string;
        };
        error?: string;
      };
      if (!res.ok || !data.prediction) {
        setError(data.error || "Could not submit prediction");
        return;
      }

      onPredictionSubmitted({
        id: data.prediction.id,
        matchId: data.prediction.matchId,
        userId: user.id,
        innings: data.prediction.innings,
        overNum: data.prediction.over,
        bucket: data.prediction.bucket,
        points: data.prediction.points,
        createdAt: data.prediction.createdAt,
      });
      setSuccessMsg(
        `Locked in ${bucket} runs for Innings ${targetOver.innings}, Over ${targetOver.over}.`
      );
    } catch {
      setError("Network error while saving prediction.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-4">
      {/* Prediction Card */}
      <section className="rounded-xl border border-line bg-card p-4">
        <div className="flex items-start justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Over Runs Prediction
            </h2>
            <p className="mt-0.5 text-xs text-muted">
              10 pts exact bucket · 3 pts adjacent · 1 pick per over
            </p>
          </div>

          {targetOver && !targetOver.locked ? (
            <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-turf border border-emerald-200">
              Open · Inn {targetOver.innings} Ov {targetOver.over}
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full bg-paper px-2.5 py-0.5 text-xs font-medium text-muted border border-line">
              <Lock className="h-3 w-3" aria-hidden="true" />
              Locked
            </span>
          )}
        </div>

        {!user && (
          <div className="mt-3 rounded-lg border border-line bg-paper px-3 py-2.5 text-xs text-muted flex items-center justify-between gap-2">
            <span>Sign in to lock your over predictions and climb the board.</span>
            <button
              type="button"
              onClick={onRequireAuth}
              className="shrink-0 rounded-md bg-pavilion px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-pavilion/90"
            >
              Sign in
            </button>
          </div>
        )}

        <div className="mt-3 grid grid-cols-3 gap-2">
          {BUCKETS.map((b) => {
            const isPicked = alreadyPredicted?.bucket === b.value;
            const disabled =
              submitting ||
              !targetOver ||
              targetOver.locked ||
              Boolean(alreadyPredicted);
            return (
              <button
                key={b.value}
                type="button"
                disabled={disabled}
                onClick={() => void handlePredict(b.value)}
                className={`min-h-[58px] rounded-lg border px-2 py-2 text-center transition-colors ${
                  isPicked
                    ? "border-turf bg-emerald-50 text-turf"
                    : disabled
                      ? "cursor-not-allowed border-line bg-paper/70 text-muted opacity-70"
                      : "border-line bg-card text-ink hover:border-turf hover:bg-emerald-50/40"
                }`}
              >
                <div className="font-mono text-sm font-bold">{b.label}</div>
                <div className="mt-0.5 text-[11px] text-muted">{b.hint}</div>
              </button>
            );
          })}
        </div>

        {alreadyPredicted && (
          <p className="mt-2.5 text-xs font-medium text-turf">
            Your pick for Inn {alreadyPredicted.innings} Ov{" "}
            {alreadyPredicted.overNum}:{" "}
            <span className="font-mono font-bold">{alreadyPredicted.bucket}</span>{" "}
            {alreadyPredicted.points !== null
              ? `(+${alreadyPredicted.points} pts)`
              : "(awaiting over end)"}
          </p>
        )}

        {error && (
          <p role="alert" className="mt-2.5 text-xs font-medium text-wicket">
            {error}
          </p>
        )}
        {successMsg && !alreadyPredicted && (
          <p role="status" className="mt-2.5 text-xs font-medium text-turf">
            {successMsg}
          </p>
        )}
      </section>

      {/* Leaderboard Card */}
      <section className="overflow-hidden rounded-xl border border-line bg-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <div className="flex items-center gap-1.5">
            <Trophy className="h-4 w-4 text-boundary" aria-hidden="true" />
            <h2 className="text-sm font-semibold text-ink">Fan Leaderboard</h2>
          </div>
          <span className="text-xs text-muted">Live Standings</span>
        </div>

        {leaderboard.length === 0 ? (
          <div className="px-4 py-6 text-center text-xs text-muted">
            No scored predictions yet. Pick the next over to get on the board.
          </div>
        ) : (
          <table className="w-full text-left text-xs">
            <caption className="sr-only">Match prediction leaderboard</caption>
            <thead>
              <tr className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                <th scope="col" className="px-4 py-2 font-medium">
                  #
                </th>
                <th scope="col" className="px-2 py-2 font-medium">
                  Fan
                </th>
                <th scope="col" className="px-2 py-2 text-right font-medium">
                  Exact
                </th>
                <th scope="col" className="px-4 py-2 text-right font-medium">
                  Pts
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line/70">
              {leaderboard.map((entry) => (
                <tr
                  key={entry.userId}
                  className={
                    user?.id === entry.userId ? "bg-emerald-50/50" : undefined
                  }
                >
                  <td className="px-4 py-2 font-mono text-muted tabular-nums">
                    {entry.rank}
                  </td>
                  <td className="px-2 py-2 font-medium text-ink">
                    {entry.name}
                  </td>
                  <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                    {entry.correctPredictions}/{entry.totalPredictions}
                  </td>
                  <td className="px-4 py-2 text-right font-mono font-bold text-ink tabular-nums">
                    {entry.points}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
