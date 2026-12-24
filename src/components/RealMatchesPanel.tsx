"use client";

import { useEffect, useState } from "react";
import { ChevronDown, ChevronUp, Globe, RefreshCw } from "lucide-react";
import { getApiBase } from "@/lib/client-cache";
import type { RealMatchItem } from "@/lib/cricapi";

interface ScorecardDetail {
  scorecard?: Array<{
    inning: string;
    batting?: Array<{
      batsman?: { name?: string };
      r?: number;
      b?: number;
      "4s"?: number;
      "6s"?: number;
      sr?: number;
      "dismissal-text"?: string;
    }>;
    bowling?: Array<{
      bowler?: { name?: string };
      o?: number;
      r?: number;
      w?: number;
      eco?: number;
    }>;
  }>;
}

export function RealMatchesPanel() {
  const [matches, setMatches] = useState<RealMatchItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [cachedAt, setCachedAt] = useState<string | null>(null);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [detailById, setDetailById] = useState<Record<string, ScorecardDetail>>({});
  const [loadingDetailId, setLoadingDetailId] = useState<string | null>(null);

  async function fetchMatches() {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`${getApiBase()}/api/real-matches`);
      if (!res.ok) throw new Error("Failed to fetch real cricket scores");
      const data = (await res.json()) as {
        matches?: RealMatchItem[];
        cachedAt?: string;
        fromCache?: boolean;
        configured?: boolean;
      };
      if (data.configured === false) {
        setError("CRICKET_API_KEY is not configured in environment.");
        setMatches([]);
      } else {
        setMatches(data.matches || []);
        setCachedAt(data.cachedAt || null);
        setFromCache(Boolean(data.fromCache));
      }
    } catch {
      setError("Could not load real match scores right now.");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void fetchMatches();
  }, []);

  async function toggleDetail(matchId: string) {
    if (expandedId === matchId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(matchId);
    if (detailById[matchId]) return;

    setLoadingDetailId(matchId);
    try {
      const res = await fetch(`${getApiBase()}/api/real-matches/${matchId}`);
      if (res.ok) {
        const json = (await res.json()) as { data?: ScorecardDetail };
        if (json.data) {
          setDetailById((prev) => ({ ...prev, [matchId]: json.data! }));
        }
      }
    } catch {
      // keep card open even if detailed scorecard unavailable
    } finally {
      setLoadingDetailId(null);
    }
  }

  return (
    <section className="rounded-xl border border-line bg-card">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Globe className="h-4 w-4 text-turf" aria-hidden="true" />
          <div>
            <h2 className="text-sm font-semibold text-ink">
              Real-World Cricket Scores
            </h2>
            <p className="text-[11px] text-muted">
              CricketData.org · Redis cached (20 min TTL)
              {cachedAt
                ? ` · ${fromCache ? "Cached" : "Fresh"} ${new Date(
                    cachedAt
                  ).toLocaleTimeString([], {
                    hour: "2-digit",
                    minute: "2-digit",
                  })}`
                : ""}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void fetchMatches()}
          disabled={loading}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper/70 disabled:opacity-50"
        >
          <RefreshCw
            className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`}
            aria-hidden="true"
          />
          <span>Refresh</span>
        </button>
      </div>

      {error && (
        <div role="alert" className="px-4 py-6 text-center text-xs text-wicket">
          {error}
        </div>
      )}

      {loading && matches.length === 0 && !error && (
        <div className="px-4 py-8 text-center text-xs text-muted">
          Loading real matches from CricketData.org…
        </div>
      )}

      {!loading && matches.length === 0 && !error && (
        <div className="px-4 py-8 text-center text-xs text-muted">
          No current real matches returned right now.
        </div>
      )}

      <ul className="divide-y divide-line">
        {matches.map((m) => {
          const isLive = m.matchStarted && !m.matchEnded;
          const isExpanded = expandedId === m.id;
          const detail = detailById[m.id];

          return (
            <li key={m.id} className="px-4 py-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`rounded px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                        isLive
                          ? "bg-emerald-100 text-turf"
                          : "bg-paper text-muted border border-line"
                      }`}
                    >
                      {isLive ? "LIVE" : m.matchType.toUpperCase()}
                    </span>
                    <span className="text-[11px] text-muted truncate">
                      {m.venue} · {m.date}
                    </span>
                  </div>
                  <h3 className="mt-1 text-sm font-semibold text-ink">
                    {m.name}
                  </h3>
                </div>

                <button
                  type="button"
                  onClick={() => void toggleDetail(m.id)}
                  aria-expanded={isExpanded}
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-md border border-line bg-paper px-2.5 py-1 text-xs font-medium text-ink hover:bg-paper/70"
                >
                  <span>Scorecard</span>
                  {isExpanded ? (
                    <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                </button>
              </div>

              {m.score && m.score.length > 0 && (
                <div className="mt-2 grid gap-1.5 sm:grid-cols-2">
                  {m.score.map((s, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-md border border-line/70 bg-paper/60 px-2.5 py-1.5 text-xs"
                    >
                      <span className="font-medium text-ink truncate pr-2">
                        {s.inning}
                      </span>
                      <span className="font-mono font-bold text-ink tabular-nums shrink-0">
                        {s.r}/{s.w} ({s.o} ov)
                      </span>
                    </div>
                  ))}
                </div>
              )}

              <p className="mt-1.5 text-xs font-medium text-turf">{m.status}</p>

              {isExpanded && (
                <div className="mt-3 rounded-lg border border-line bg-paper/50 p-3 text-xs">
                  {loadingDetailId === m.id ? (
                    <p className="text-muted">Loading detailed scorecard…</p>
                  ) : detail?.scorecard && detail.scorecard.length > 0 ? (
                    <div className="space-y-3">
                      {detail.scorecard.map((inn, idx) => (
                        <div key={idx} className="space-y-1.5">
                          <h4 className="font-semibold text-ink">
                            {inn.inning}
                          </h4>
                          {inn.batting && inn.batting.length > 0 && (
                            <div className="overflow-x-auto">
                              <table className="w-full text-left text-[11px]">
                                <thead>
                                  <tr className="border-b border-line text-muted">
                                    <th className="py-1 pr-2">Batter</th>
                                    <th className="py-1 px-1 text-right">R</th>
                                    <th className="py-1 px-1 text-right">B</th>
                                    <th className="py-1 px-1 text-right">4s</th>
                                    <th className="py-1 px-1 text-right">6s</th>
                                    <th className="py-1 pl-1 text-right">SR</th>
                                  </tr>
                                </thead>
                                <tbody className="divide-y divide-line/50">
                                  {inn.batting.slice(0, 8).map((b, bi) => (
                                    <tr key={bi}>
                                      <td className="py-1 pr-2">
                                        <span className="font-medium text-ink">
                                          {b.batsman?.name || "Batter"}
                                        </span>
                                      </td>
                                      <td className="py-1 px-1 text-right font-mono font-semibold tabular-nums">
                                        {b.r ?? 0}
                                      </td>
                                      <td className="py-1 px-1 text-right font-mono text-muted tabular-nums">
                                        {b.b ?? 0}
                                      </td>
                                      <td className="py-1 px-1 text-right font-mono text-muted tabular-nums">
                                        {b["4s"] ?? 0}
                                      </td>
                                      <td className="py-1 px-1 text-right font-mono text-muted tabular-nums">
                                        {b["6s"] ?? 0}
                                      </td>
                                      <td className="py-1 pl-1 text-right font-mono text-muted tabular-nums">
                                        {b.sr ?? 0}
                                      </td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-muted">
                      Detailed player scorecard is not published for this match on the free tier.
                    </p>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
