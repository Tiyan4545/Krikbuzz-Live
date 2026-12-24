"use client";

import type { MatchScorecard } from "@/lib/types";

interface ScorecardViewProps {
  scorecard: MatchScorecard | null;
}

export function ScorecardView({ scorecard }: ScorecardViewProps) {
  if (!scorecard || scorecard.inningsCards.length === 0) {
    return (
      <div className="rounded-xl border border-line bg-card p-6 text-center text-sm text-muted">
        Scorecard will appear once the first ball is bowled.
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {[...scorecard.inningsCards].reverse().map((card) => (
        <section
          key={card.innings}
          className="overflow-hidden rounded-xl border border-line bg-card"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line bg-paper/70 px-4 py-2.5">
            <h2 className="text-sm font-semibold text-ink">
              Innings {card.innings} · {card.battingTeam}
            </h2>
            <span className="font-mono text-sm font-bold text-ink tabular-nums">
              {card.runs}/{card.wickets}{" "}
              <span className="font-normal text-muted">
                ({card.overs} ov · RR {card.runRate})
              </span>
            </span>
          </div>

          {/* Batting table */}
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs sm:text-sm">
              <caption className="sr-only">
                {card.battingTeam} batting scorecard
              </caption>
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Batter
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    R
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    B
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    4s
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    6s
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    SR
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {card.batsmen.length === 0 ? (
                  <tr>
                    <td
                      colSpan={6}
                      className="px-4 py-4 text-center text-xs text-muted"
                    >
                      No batters recorded yet.
                    </td>
                  </tr>
                ) : (
                  card.batsmen.map((b) => (
                    <tr key={b.name}>
                      <td className="px-4 py-2">
                        <div className="font-medium text-ink">
                          {b.name}
                          {!b.isOut && b.onStrike ? "*" : ""}
                        </div>
                        <div className="text-[11px] text-muted">
                          {b.isOut ? b.dismissal : "not out"}
                        </div>
                      </td>
                      <td className="px-2 py-2 text-right font-mono font-semibold text-ink tabular-nums">
                        {b.runs}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                        {b.balls}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                        {b.fours}
                      </td>
                      <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                        {b.sixes}
                      </td>
                      <td className="px-4 py-2 text-right font-mono text-muted tabular-nums">
                        {b.strikeRate.toFixed(1)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line bg-paper/40 px-4 py-2 text-xs text-muted">
            <span>
              Extras: <strong className="text-ink">{card.extras.total}</strong>{" "}
              (wd {card.extras.wides}, nb {card.extras.noballs}, b{" "}
              {card.extras.byes}, lb {card.extras.legbyes})
            </span>
            {card.fallOfWickets.length > 0 && (
              <span className="truncate">
                FoW:{" "}
                {card.fallOfWickets
                  .map((f) => `${f.wicketNumber}-${f.score} (${f.player})`)
                  .join(", ")}
              </span>
            )}
          </div>

          {/* Bowling table */}
          <div className="overflow-x-auto border-t border-line">
            <table className="w-full text-left text-xs sm:text-sm">
              <caption className="sr-only">
                {card.bowlingTeam} bowling figures
              </caption>
              <thead>
                <tr className="border-b border-line text-[11px] uppercase tracking-wider text-muted">
                  <th scope="col" className="px-4 py-2 font-medium">
                    Bowler
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    O
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    R
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium">
                    W
                  </th>
                  <th scope="col" className="px-4 py-2 text-right font-medium">
                    Econ
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line/70">
                {card.bowlers.map((bw) => (
                  <tr key={bw.name}>
                    <td className="px-4 py-2 font-medium text-ink">{bw.name}</td>
                    <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                      {bw.overs}
                    </td>
                    <td className="px-2 py-2 text-right font-mono text-muted tabular-nums">
                      {bw.runs}
                    </td>
                    <td className="px-2 py-2 text-right font-mono font-semibold text-ink tabular-nums">
                      {bw.wickets}
                    </td>
                    <td className="px-4 py-2 text-right font-mono text-muted tabular-nums">
                      {bw.economy.toFixed(2)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}
