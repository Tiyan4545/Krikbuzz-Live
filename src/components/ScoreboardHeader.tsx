"use client";

import { Bell, BellOff, LogOut, Shield, User, Wifi, WifiOff } from "lucide-react";
import type { AuthUser, BallRecord, MatchRecord, MatchScorecard } from "@/lib/types";

export type ConnectionState = "connecting" | "live" | "replaying" | "offline";

interface ScoreboardHeaderProps {
  matches: MatchRecord[];
  activeMatchId: string;
  onSelectMatch: (id: string) => void;
  scorecard: MatchScorecard | null;
  connectionState: ConnectionState;
  lastSeq: number;
  user: AuthUser | null;
  onOpenAuth: () => void;
  onLogout: () => void;
  pushEnabled: boolean;
  pushLoading: boolean;
  onTogglePush: () => void;
}

export function ballBadgeLabel(ball: BallRecord): string {
  if (ball.isWicket) return "W";
  if (ball.extraType === "wide") {
    return ball.extras > 1 ? `${ball.extras}wd` : "wd";
  }
  if (ball.extraType === "noball") {
    return ball.runsOffBat > 0 ? `${ball.runsOffBat}nb` : "nb";
  }
  if (ball.extraType === "bye") return `${ball.extras}b`;
  if (ball.extraType === "legbye") return `${ball.extras}lb`;
  return ball.runsOffBat === 0 ? "•" : String(ball.runsOffBat);
}

export function ballBadgeClasses(ball: BallRecord): string {
  if (ball.isWicket) {
    return "bg-wicket text-white border-wicket";
  }
  if (ball.runsOffBat === 6) {
    return "bg-boundary text-white border-boundary";
  }
  if (ball.runsOffBat === 4) {
    return "bg-turf text-white border-turf";
  }
  if (ball.extraType) {
    return "bg-white/15 text-[#FAF9F5] border-white/25";
  }
  return "bg-white/10 text-[#E5E4DE] border-white/15";
}

export function ScoreboardHeader({
  matches,
  activeMatchId,
  onSelectMatch,
  scorecard,
  connectionState,
  lastSeq,
  user,
  onOpenAuth,
  onLogout,
  pushEnabled,
  pushLoading,
  onTogglePush,
}: ScoreboardHeaderProps) {
  const activeCard =
    scorecard?.inningsCards.find(
      (c) => c.innings === scorecard.currentInnings
    ) || scorecard?.inningsCards[0];
  const firstInnings = scorecard?.inningsCards.find((c) => c.innings === 1);

  return (
    <header className="sticky top-0 z-30 border-b border-white/10 bg-pavilion text-[#FAF9F5]">
      <div className="mx-auto max-w-6xl px-3 py-2.5 sm:px-5">
        {/* Top utility strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-white/10">
          <div className="flex items-center gap-3 min-w-0">
            <div className="flex items-center gap-2">
              <span
                className="inline-block h-2.5 w-2.5 rounded-full bg-emerald-400"
                aria-hidden="true"
              />
              <span className="text-sm font-bold tracking-tight sm:text-base">
                Krikbuzz Live
              </span>
            </div>

            <nav aria-label="Matches" className="flex items-center gap-1.5 overflow-x-auto">
              {matches.map((m) => {
                const selected = m.id === activeMatchId;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onSelectMatch(m.id)}
                    className={`min-h-[34px] whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                      selected
                        ? "bg-turf text-white"
                        : "bg-white/10 text-white/75 hover:bg-white/15 hover:text-white"
                    }`}
                  >
                    {m.teamAShort} v {m.teamBShort}
                    {m.id === "demo" ? " · Demo" : ""}
                  </button>
                );
              })}
            </nav>
          </div>

          <div className="flex items-center gap-2">
            {/* Connection & Sync status */}
            <div
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-mono tabular-nums ${
                connectionState === "live"
                  ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-300"
                  : connectionState === "replaying"
                    ? "border-amber-400/40 bg-amber-400/15 text-amber-200"
                    : connectionState === "offline"
                      ? "border-rose-400/40 bg-rose-500/15 text-rose-200"
                      : "border-white/20 bg-white/10 text-white/75"
              }`}
            >
              {connectionState === "offline" ? (
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Wifi className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span>
                {connectionState === "live" && `LIVE · #${lastSeq}`}
                {connectionState === "replaying" && "SYNCING..."}
                {connectionState === "connecting" && "CONNECTING"}
                {connectionState === "offline" &&
                  `OFFLINE · CACHED #${lastSeq}`}
              </span>
            </div>

            {/* Wicket Push Toggle */}
            <button
              type="button"
              onClick={onTogglePush}
              disabled={pushLoading}
              aria-pressed={pushEnabled}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                pushEnabled
                  ? "border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                  : "border-white/15 bg-white/10 text-white/80 hover:bg-white/15"
              }`}
            >
              {pushEnabled ? (
                <Bell className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <BellOff className="h-3.5 w-3.5" aria-hidden="true" />
              )}
              <span className="hidden sm:inline">
                {pushEnabled ? "Wicket Alerts On" : "Wicket Alerts"}
              </span>
              <span className="sr-only sm:hidden">Toggle wicket alerts</span>
            </button>

            {/* Auth Button */}
            {user ? (
              <div className="flex items-center gap-1.5">
                <span className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-white/10 px-2.5 py-1 text-xs font-medium text-white">
                  {user.role === "admin" ? (
                    <Shield className="h-3.5 w-3.5 text-amber-300" aria-hidden="true" />
                  ) : (
                    <User className="h-3.5 w-3.5 text-emerald-300" aria-hidden="true" />
                  )}
                  <span className="max-w-[96px] truncate">{user.name}</span>
                </span>
                <button
                  type="button"
                  onClick={onLogout}
                  aria-label="Log out"
                  className="inline-flex min-h-[34px] min-w-[34px] items-center justify-center rounded-md border border-white/15 bg-white/5 text-white/75 hover:bg-white/15 hover:text-white"
                >
                  <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={onOpenAuth}
                className="min-h-[34px] rounded-md bg-[#FAF9F5] px-3 py-1 text-xs font-semibold text-pavilion hover:bg-white"
              >
                Sign in
              </button>
            )}
          </div>
        </div>

        {/* Main Scoreboard Body */}
        {scorecard ? (
          <div className="pt-2.5">
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
              <div>
                <p className="text-[11px] uppercase tracking-wider text-white/60">
                  {scorecard.match.venue} · {scorecard.match.oversPerInnings}{" "}
                  Overs Match
                </p>
                <h1 className="mt-0.5 text-base font-semibold text-white sm:text-lg">
                  {scorecard.match.title}
                </h1>
              </div>

              <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="text-xs font-semibold uppercase tracking-wide text-emerald-300">
                    {activeCard?.battingTeam || scorecard.match.teamA}
                  </span>
                  <span className="font-mono text-2xl font-bold tracking-tight text-white tabular-nums sm:text-3xl">
                    {scorecard.runs}/{scorecard.wickets}
                  </span>
                  <span className="font-mono text-sm text-white/75 tabular-nums">
                    ({scorecard.overs} ov)
                  </span>
                </div>

                <div className="flex items-center gap-3 font-mono text-xs text-white/75 tabular-nums">
                  <span>CRR {scorecard.runRate}</span>
                  {scorecard.target !== null && (
                    <span className="text-amber-300">
                      TGT {scorecard.target} · RRR {scorecard.requiredRunRate || "—"}
                    </span>
                  )}
                </div>
              </div>
            </div>

            {/* Sub-row: Crease & This Over strip */}
            <div className="mt-2.5 flex flex-col gap-2 border-t border-white/10 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-white/80">
                <span>
                  Bat:{" "}
                  <strong className="font-medium text-white">
                    {scorecard.currentStriker || "—"}*
                  </strong>
                  {scorecard.currentNonStriker
                    ? ` · ${scorecard.currentNonStriker}`
                    : ""}
                </span>
                <span>
                  Bowl:{" "}
                  <strong className="font-medium text-white">
                    {scorecard.currentBowler || "—"}
                  </strong>
                </span>
                {scorecard.currentInnings === 2 && firstInnings && (
                  <span className="text-white/65">
                    1st Inn: {firstInnings.battingTeam} {firstInnings.runs}/
                    {firstInnings.wickets}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="mr-1 text-[11px] font-medium uppercase tracking-wider text-white/55">
                  This Over
                </span>
                {scorecard.thisOver.length === 0 ? (
                  <span className="text-xs text-white/50">Waiting for ball…</span>
                ) : (
                  scorecard.thisOver.map((b) => (
                    <span
                      key={b.seq}
                      title={`${b.displayOver} · ${b.batsman}`}
                      className={`inline-flex h-6 min-w-[24px] items-center justify-center rounded-full border px-1.5 font-mono text-[11px] font-semibold tabular-nums ${ballBadgeClasses(
                        b
                      )}`}
                    >
                      {ballBadgeLabel(b)}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        ) : (
          <div className="py-3 text-xs text-white/70">
            Loading live match scoreboard…
          </div>
        )}
      </div>
    </header>
  );
}
