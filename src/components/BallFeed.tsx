"use client";

import { Sparkles } from "lucide-react";
import type { BallRecord, InningsSummaryRecord } from "@/lib/types";
import { ballBadgeLabel } from "./ScoreboardHeader";

interface BallFeedProps {
  balls: BallRecord[];
  summaries: InningsSummaryRecord[];
  loading: boolean;
}

function feedChipStyle(ball: BallRecord): string {
  if (ball.isWicket) return "bg-wicket text-white border-wicket";
  if (ball.runsOffBat === 6) return "bg-boundary text-white border-boundary";
  if (ball.runsOffBat === 4) return "bg-turf text-white border-turf";
  if (ball.extraType) return "bg-amber-50 text-amber-900 border-amber-300";
  return "bg-paper text-ink border-line";
}

export function BallFeed({ balls, summaries, loading }: BallFeedProps) {
  const ordered = [...balls].sort((a, b) => b.seq - a.seq);

  if (loading && ordered.length === 0) {
    return (
      <div
        className="kb-skeleton space-y-3 rounded-xl border border-line bg-card p-4"
        aria-busy="true"
        aria-hidden="true"
      >
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-start gap-3 border-b border-line/60 pb-3 last:border-0">
            <div className="kb-skel-bar h-8 w-8 shrink-0" />
            <div className="flex-1 space-y-2">
              <div className="kb-skel-bar h-4 w-44" />
              <div className="kb-skel-bar h-4 w-full" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {summaries.length > 0 && (
        <section aria-label="AI Innings Summaries" className="space-y-2.5">
          {summaries.map((sum) => (
            <article
              key={sum.id}
              className="rounded-xl border border-emerald-200 bg-emerald-50/60 p-3.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-turf">
                  <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>
                    Innings {sum.innings} AI Summary · {sum.battingTeam}
                  </span>
                </div>
                <span className="font-mono text-xs font-semibold text-ink tabular-nums">
                  {sum.scoreLine}
                </span>
              </div>
              <ul className="mt-2 list-disc space-y-1 pl-4 text-xs leading-relaxed text-ink">
                {sum.highlights.map((h, i) => (
                  <li key={i}>{h}</li>
                ))}
              </ul>
            </article>
          ))}
        </section>
      )}

      <div className="rounded-xl border border-line bg-card">
        <div className="flex items-center justify-between border-b border-line px-4 py-2.5">
          <h2 className="text-sm font-semibold text-ink">
            Ball-by-Ball Commentary
          </h2>
          <span className="font-mono text-xs text-muted tabular-nums">
            {ordered.length} deliveries
          </span>
        </div>

        {ordered.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-muted">
            Waiting for the next delivery from the pitch…
          </div>
        ) : (
          <ul className="divide-y divide-line">
            {ordered.map((ball) => (
              <li
                key={ball.seq}
                className="flex items-start gap-3 px-4 py-3 transition-colors hover:bg-paper/60"
              >
                <div className="flex flex-col items-center gap-1 pt-0.5">
                  <span className="font-mono text-xs font-semibold text-muted tabular-nums">
                    {ball.displayOver}
                  </span>
                  <span
                    className={`inline-flex h-7 min-w-[28px] items-center justify-center rounded-md border px-1.5 font-mono text-xs font-bold tabular-nums ${feedChipStyle(
                      ball
                    )}`}
                  >
                    {ballBadgeLabel(ball)}
                  </span>
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
                    <span>
                      <strong className="font-semibold text-ink">
                        {ball.bowler}
                      </strong>{" "}
                      to{" "}
                      <strong className="font-semibold text-ink">
                        {ball.batsman}
                      </strong>
                    </span>
                    <span className="font-mono text-[11px] tabular-nums">
                      {ball.teamScore}/{ball.teamWickets} · #{ball.seq}
                    </span>
                  </div>
                  <p className="mt-1 text-sm leading-snug text-ink">
                    {ball.commentary ||
                      `${ball.runsOffBat + ball.extras} run(s) scored.`}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
