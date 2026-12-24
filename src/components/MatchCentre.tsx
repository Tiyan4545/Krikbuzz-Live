"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  getApiBase,
  getWsUrl,
  loadMatchSnapshot,
  loadSavedAuth,
  saveAuth,
  saveMatchSnapshot,
  urlBase64ToUint8Array,
} from "@/lib/client-cache";
import type {
  AuthUser,
  BallRecord,
  ChatMessage,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchRecord,
  MatchScorecard,
  PredictionRecord,
  WsOutboundEvent,
} from "@/lib/types";
import { ScoreboardHeader, type ConnectionState } from "./ScoreboardHeader";
import { BallFeed } from "./BallFeed";
import { ScorecardView } from "./ScorecardView";
import { PredictionsPanel } from "./PredictionsPanel";
import { FanChatPanel } from "./FanChatPanel";
import { AskMatchPanel } from "./AskMatchPanel";
import { AdminSimPanel } from "./AdminSimPanel";
import { AuthDialog } from "./AuthDialog";
import { RealMatchesPanel } from "./RealMatchesPanel";

type PrimaryTab = "live" | "scorecard" | "real" | "predict" | "chat" | "ask";
type LeftDesktopTab = "live" | "scorecard" | "real";
type RightDesktopTab = "predict" | "chat" | "ask";

interface ApiMatchItem extends MatchRecord {
  scorecard: MatchScorecard;
  recentBalls: BallRecord[];
  summaries: InningsSummaryRecord[];
}

export function MatchCentre() {
  const [matches, setMatches] = useState<MatchRecord[]>([]);
  const [activeMatchId, setActiveMatchId] = useState<string>("demo");
  const [scorecard, setScorecard] = useState<MatchScorecard | null>(null);
  const [balls, setBalls] = useState<BallRecord[]>([]);
  const [summaries, setSummaries] = useState<InningsSummaryRecord[]>([]);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [myPredictions, setMyPredictions] = useState<PredictionRecord[]>([]);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [connectionState, setConnectionState] =
    useState<ConnectionState>("connecting");

  const [auth, setAuth] = useState<{ token: string; user: AuthUser } | null>(
    null
  );
  const [authDialogOpen, setAuthDialogOpen] = useState(false);

  const [mobileTab, setMobileTab] = useState<PrimaryTab>("live");
  const [leftTab, setLeftTab] = useState<LeftDesktopTab>("live");
  const [rightTab, setRightTab] = useState<RightDesktopTab>("predict");

  const [pushEnabled, setPushEnabled] = useState(false);
  const [pushLoading, setPushLoading] = useState(false);
  const [liveAnnouncement, setLiveAnnouncement] = useState("");

  const lastSeqRef = useRef<number>(0);
  const [displaySeq, setDisplaySeq] = useState<number>(0);
  const wsRef = useRef<WebSocket | null>(null);

  // Restore saved auth and register PWA Service Worker
  useEffect(() => {
    const saved = loadSavedAuth();
    if (saved) setAuth(saved);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker
        .register("/sw.js")
        .then(async (reg) => {
          const existing = await reg.pushManager.getSubscription();
          if (existing) setPushEnabled(true);
        })
        .catch(() => {});
    }
  }, []);

  const loadMatchData = useCallback(
    async (matchId: string, token: string | null) => {
      setLoading(true);
      setErrorBanner(null);

      try {
        const apiBase = getApiBase();
        const [matchesRes, lbRes, chatRes] = await Promise.all([
          fetch(`${apiBase}/api/matches`),
          fetch(`${apiBase}/api/matches/${matchId}/leaderboard`),
          fetch(`${apiBase}/api/matches/${matchId}/chat`),
        ]);

        if (!matchesRes.ok) {
          throw new Error("Failed to fetch matches");
        }

        const matchesJson = (await matchesRes.json()) as {
          matches: ApiMatchItem[];
        };
        setMatches(matchesJson.matches);

        const active =
          matchesJson.matches.find((m) => m.id === matchId) ||
          matchesJson.matches[0];

        if (active) {
          setScorecard(active.scorecard);
          setBalls(active.recentBalls);
          setSummaries(active.summaries || []);
          const seq = active.scorecard.lastSeq || 0;
          lastSeqRef.current = seq;
          setDisplaySeq(seq);

          const lbJson = lbRes.ok
            ? ((await lbRes.json()) as { leaderboard: LeaderboardEntry[] })
            : { leaderboard: [] };
          setLeaderboard(lbJson.leaderboard || []);

          saveMatchSnapshot(matchId, {
            scorecard: active.scorecard,
            balls: active.recentBalls,
            summaries: active.summaries || [],
            leaderboard: lbJson.leaderboard || [],
            lastSeq: seq,
            savedAt: new Date().toISOString(),
          });
        }

        if (chatRes.ok) {
          const chatJson = (await chatRes.json()) as { messages: ChatMessage[] };
          setChatMessages(chatJson.messages || []);
        }

        if (token) {
          const predRes = await fetch(
            `${apiBase}/api/matches/${matchId}/predictions`,
            { headers: { Authorization: `Bearer ${token}` } }
          );
          if (predRes.ok) {
            const predJson = (await predRes.json()) as {
              predictions: PredictionRecord[];
            };
            setMyPredictions(predJson.predictions || []);
          }
        } else {
          setMyPredictions([]);
        }
      } catch {
        // Offline PWA fallback from cached snapshot
        const cached = loadMatchSnapshot(matchId);
        if (cached) {
          setScorecard(cached.scorecard);
          setBalls(cached.balls);
          setSummaries(cached.summaries);
          setLeaderboard(cached.leaderboard);
          lastSeqRef.current = cached.lastSeq;
          setDisplaySeq(cached.lastSeq);
          setConnectionState("offline");
          setErrorBanner(
            "You appear offline. Showing your last synced scorecard and ball feed."
          );
        } else {
          setErrorBanner(
            "Unable to load live match data. Please check your connection and retry."
          );
        }
      } finally {
        setLoading(false);
      }
    },
    []
  );

  useEffect(() => {
    void loadMatchData(activeMatchId, auth?.token || null);
  }, [activeMatchId, auth?.token, loadMatchData]);

  // Persist snapshot whenever live scorecard/balls update
  useEffect(() => {
    if (!scorecard) return;
    saveMatchSnapshot(activeMatchId, {
      scorecard,
      balls,
      summaries,
      leaderboard,
      lastSeq: lastSeqRef.current,
      savedAt: new Date().toISOString(),
    });
  }, [activeMatchId, balls, leaderboard, scorecard, summaries]);

  // WebSocket live connection + automatic missed-ball replay on reconnect (+ HTTP poll fallback)
  useEffect(() => {
    let closedByEffect = false;
    let reconnectAttempt = 0;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    function stopPolling() {
      if (pollTimer) {
        clearInterval(pollTimer);
        pollTimer = null;
      }
    }

    function startPollingFallback() {
      if (pollTimer || closedByEffect) return;
      const poll = async () => {
        if (closedByEffect || (typeof navigator !== "undefined" && !navigator.onLine)) {
          return;
        }
        try {
          const apiBase = getApiBase();
          const [mRes, cRes, lRes] = await Promise.all([
            fetch(`${apiBase}/api/matches`),
            fetch(`${apiBase}/api/matches/${activeMatchId}/chat`),
            fetch(`${apiBase}/api/matches/${activeMatchId}/leaderboard`),
          ]);
          if (mRes.ok) {
            const mJson = (await mRes.json()) as { matches: ApiMatchItem[] };
            const found = mJson.matches.find((m) => m.id === activeMatchId);
            if (found) {
              setMatches(mJson.matches);
              setScorecard(found.scorecard);
              setBalls(found.recentBalls);
              setSummaries(found.summaries || []);
              const seq = found.scorecard.lastSeq || 0;
              if (seq > lastSeqRef.current) {
                lastSeqRef.current = seq;
                setDisplaySeq(seq);
              }
              setConnectionState("live");
              setErrorBanner(null);
            }
          }
          if (cRes.ok) {
            const cJson = (await cRes.json()) as { messages: ChatMessage[] };
            setChatMessages(cJson.messages || []);
          }
          if (lRes.ok) {
            const lJson = (await lRes.json()) as { leaderboard: LeaderboardEntry[] };
            setLeaderboard(lJson.leaderboard || []);
          }
        } catch {
          // ignore transient poll errors
        }
      };
      void poll();
      pollTimer = setInterval(() => void poll(), 3000);
    }

    function connect() {
      if (closedByEffect) return;
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setConnectionState("offline");
        return;
      }

      if (
        !process.env.NEXT_PUBLIC_WS_URL &&
        typeof window !== "undefined" &&
        window.location.hostname.endsWith(".vercel.app")
      ) {
        startPollingFallback();
        return;
      }

      if (!pollTimer) {
        setConnectionState(
          lastSeqRef.current > 0 ? "replaying" : "connecting"
        );
      }

      const ws = new WebSocket(getWsUrl(activeMatchId, lastSeqRef.current));
      wsRef.current = ws;

      ws.onopen = () => {
        reconnectAttempt = 0;
        stopPolling();
        setConnectionState("live");
        setErrorBanner(null);
      };

      ws.onmessage = (event) => {
        try {
          const payload = JSON.parse(String(event.data)) as WsOutboundEvent;
          if (payload.matchId !== activeMatchId) return;

          if (payload.type === "ball") {
            const incomingBall = payload.ball;
            if (payload.seq > lastSeqRef.current) {
              lastSeqRef.current = payload.seq;
              setDisplaySeq(payload.seq);
            }

            setBalls((prev) => {
              const filtered =
                prev.length > 0 &&
                prev[prev.length - 1].cycleNumber !== incomingBall.cycleNumber
                  ? []
                  : prev;
              if (filtered.some((b) => b.seq === incomingBall.seq)) {
                return filtered.map((b) =>
                  b.seq === incomingBall.seq ? incomingBall : b
                );
              }
              return [...filtered, incomingBall].slice(-60);
            });

            if (payload.scorecard && payload.scorecard.match.title) {
              setScorecard(payload.scorecard);
            } else if (payload.replayed) {
              // Refresh full scorecard after replay burst if needed
              void fetch(`${getApiBase()}/api/matches`)
                .then((r) => (r.ok ? r.json() : null))
                .then((d: { matches?: ApiMatchItem[] } | null) => {
                  const found = d?.matches?.find(
                    (m) => m.id === activeMatchId
                  );
                  if (found) setScorecard(found.scorecard);
                })
                .catch(() => {});
            }

            if (incomingBall.isWicket) {
              setLiveAnnouncement(
                `Wicket! ${incomingBall.batsman} out, ${incomingBall.teamScore} for ${incomingBall.teamWickets}.`
              );
              if (
                typeof Notification !== "undefined" &&
                Notification.permission === "granted" &&
                document.hidden
              ) {
                new Notification("WICKET! Krikbuzz Live", {
                  body: `${incomingBall.batsman} out · ${incomingBall.teamScore}/${incomingBall.teamWickets} (${incomingBall.displayOver})`,
                  icon: "/icon.svg",
                });
              }
            }
          } else if (payload.type === "commentary") {
            setBalls((prev) =>
              prev.map((b) =>
                b.seq === payload.seq
                  ? { ...b, commentary: payload.commentary }
                  : b
              )
            );
          } else if (payload.type === "chat") {
            setChatMessages((prev) => {
              if (prev.some((m) => m.id === payload.message.id)) return prev;
              return [...prev, payload.message].slice(-60);
            });
          } else if (payload.type === "prediction_scored") {
            setLeaderboard(payload.leaderboard);
            setMyPredictions((prev) =>
              prev.map((p) =>
                p.innings === payload.innings && p.overNum === payload.over
                  ? {
                      ...p,
                      points:
                        p.bucket === payload.actualBucket
                          ? 10
                          : Math.abs(
                                ["0-5", "6-10", "11+"].indexOf(p.bucket) -
                                  ["0-5", "6-10", "11+"].indexOf(
                                    payload.actualBucket
                                  )
                              ) === 1
                            ? 3
                            : 0,
                    }
                  : p
              )
            );
            setLiveAnnouncement(
              `Over ${payload.over} scored ${payload.actualRuns} runs (${payload.actualBucket}). Leaderboard updated.`
            );
          } else if (payload.type === "innings_summary") {
            setSummaries((prev) => {
              if (prev.some((s) => s.id === payload.summary.id)) return prev;
              return [payload.summary, ...prev].slice(0, 4);
            });
          }
        } catch {
          // ignore malformed event
        }
      };

      ws.onclose = () => {
        if (closedByEffect) return;
        reconnectAttempt += 1;
        if (reconnectAttempt >= 2 && navigator.onLine) {
          startPollingFallback();
        } else {
          setConnectionState(navigator.onLine ? "replaying" : "offline");
        }
        const delay = Math.min(
          1000 * Math.pow(1.6, reconnectAttempt) + Math.random() * 400,
          30000
        );
        reconnectTimer = setTimeout(connect, delay);
      };

      ws.onerror = () => {
        ws.close();
      };
    }

    const handleOnline = () => {
      setErrorBanner(null);
      if (!wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) {
        connect();
      }
    };
    const handleOffline = () => {
      stopPolling();
      setConnectionState("offline");
      setErrorBanner(
        "Connection lost — viewing offline cached scorecard. Missed balls will auto-sync when back online."
      );
    };

    window.addEventListener("online", handleOnline);
    window.addEventListener("offline", handleOffline);
    connect();

    return () => {
      closedByEffect = true;
      stopPolling();
      window.removeEventListener("online", handleOnline);
      window.removeEventListener("offline", handleOffline);
      if (reconnectTimer) clearTimeout(reconnectTimer);
      wsRef.current?.close();
    };
  }, [activeMatchId]);

  async function handleTogglePush() {
    if (typeof Notification === "undefined" || !("serviceWorker" in navigator)) {
      setErrorBanner("Push notifications are not supported in this browser.");
      return;
    }

    setPushLoading(true);
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setErrorBanner("Notification permission was not granted.");
        return;
      }

      const reg = await navigator.serviceWorker.ready;
      const existing = await reg.pushManager.getSubscription();
      if (existing && pushEnabled) {
        await existing.unsubscribe();
        setPushEnabled(false);
        return;
      }

      const vapidRes = await fetch(`${getApiBase()}/api/push/vapid-public-key`);
      const { publicKey } = (await vapidRes.json()) as { publicKey: string };

      const sub =
        existing ||
        (await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(publicKey) as unknown as BufferSource,
        }));

      const json = sub.toJSON();
      await fetch(`${getApiBase()}/api/push/subscribe`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(auth?.token ? { Authorization: `Bearer ${auth.token}` } : {}),
        },
        body: JSON.stringify({
          endpoint: json.endpoint,
          keys: json.keys,
        }),
      });
      setPushEnabled(true);
      setLiveAnnouncement("Wicket push alerts enabled.");
    } catch {
      setErrorBanner("Could not enable push alerts.");
    } finally {
      setPushLoading(false);
    }
  }

  function handleTabKeyDown<T extends string>(
    e: React.KeyboardEvent,
    tabs: T[],
    current: T,
    setTab: (val: T) => void
  ) {
    const idx = tabs.indexOf(current);
    if (idx === -1) return;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      setTab(tabs[(idx + 1) % tabs.length]);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      setTab(tabs[(idx - 1 + tabs.length) % tabs.length]);
    }
  }

  const mobileTabs: Array<{ id: PrimaryTab; label: string }> = [
    { id: "live", label: "Live" },
    { id: "scorecard", label: "Scorecard" },
    { id: "real", label: "Real Scores" },
    { id: "predict", label: "Predict" },
    { id: "chat", label: "Chat" },
    { id: "ask", label: "Ask AI" },
  ];

  return (
    <div className="min-h-screen flex flex-col bg-paper">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-50 focus:rounded-md focus:bg-turf focus:px-3 focus:py-2 focus:text-xs focus:font-semibold focus:text-white"
      >
        Skip to match centre
      </a>

      {/* Centralized screen-reader live announcer */}
      <p className="sr-only" aria-live="polite" aria-atomic="true">
        {liveAnnouncement}
      </p>

      <ScoreboardHeader
        matches={matches}
        activeMatchId={activeMatchId}
        onSelectMatch={(id) => {
          lastSeqRef.current = 0;
          setDisplaySeq(0);
          setBalls([]);
          setSummaries([]);
          setActiveMatchId(id);
        }}
        scorecard={scorecard}
        connectionState={connectionState}
        lastSeq={displaySeq}
        user={auth?.user || null}
        onOpenAuth={() => setAuthDialogOpen(true)}
        onLogout={() => {
          saveAuth(null);
          setAuth(null);
          setMyPredictions([]);
        }}
        pushEnabled={pushEnabled}
        pushLoading={pushLoading}
        onTogglePush={() => void handleTogglePush()}
      />

      {errorBanner && (
        <div
          role="status"
          className="border-b border-amber-200 bg-amber-50 px-4 py-2 text-center text-xs font-medium text-amber-950"
        >
          {errorBanner}
        </div>
      )}

      {/* Mobile Segmented Tabs */}
      <div className="sticky top-[132px] z-20 border-b border-line bg-card lg:hidden">
        <div
          role="tablist"
          aria-label="Match sections"
          onKeyDown={(e) =>
            handleTabKeyDown(
              e,
              mobileTabs.map((t) => t.id),
              mobileTab,
              setMobileTab
            )
          }
          className="mx-auto flex max-w-6xl overflow-x-auto px-2"
        >
          {mobileTabs.map((tab) => {
            const selected = mobileTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                id={`mob-tab-${tab.id}`}
                aria-selected={selected}
                tabIndex={selected ? 0 : -1}
                onClick={() => setMobileTab(tab.id)}
                className={`kb-tab min-h-[44px] flex-1 whitespace-nowrap px-3 text-xs font-semibold transition-colors ${
                  selected ? "text-turf" : "text-muted hover:text-ink"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>
      </div>

      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-6xl flex-1 px-3 py-4 sm:px-5"
      >
        {/* Mobile Single-Column View */}
        <div className="lg:hidden space-y-4">
          {auth?.user.role === "admin" && (
            <AdminSimPanel matchId={activeMatchId} token={auth.token} />
          )}

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-live"
            hidden={mobileTab !== "live"}
          >
            <BallFeed balls={balls} summaries={summaries} loading={loading} />
          </div>

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-scorecard"
            hidden={mobileTab !== "scorecard"}
          >
            <ScorecardView scorecard={scorecard} />
          </div>

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-real"
            hidden={mobileTab !== "real"}
          >
            <RealMatchesPanel />
          </div>

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-predict"
            hidden={mobileTab !== "predict"}
          >
            <PredictionsPanel
              matchId={activeMatchId}
              scorecard={scorecard}
              leaderboard={leaderboard}
              myPredictions={myPredictions}
              token={auth?.token || null}
              user={auth?.user || null}
              onRequireAuth={() => setAuthDialogOpen(true)}
              onPredictionSubmitted={(pred) =>
                setMyPredictions((prev) => [...prev, pred])
              }
            />
          </div>

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-chat"
            hidden={mobileTab !== "chat"}
          >
            <FanChatPanel
              matchId={activeMatchId}
              messages={chatMessages}
              token={auth?.token || null}
              user={auth?.user || null}
              onRequireAuth={() => setAuthDialogOpen(true)}
              onMessagePosted={(msg) =>
                setChatMessages((prev) =>
                  prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                )
              }
            />
          </div>

          <div
            role="tabpanel"
            aria-labelledby="mob-tab-ask"
            hidden={mobileTab !== "ask"}
          >
            <AskMatchPanel matchId={activeMatchId} />
          </div>
        </div>

        {/* Desktop Asymmetric 2-Column Broadcast Desk */}
        <div className="hidden lg:grid lg:grid-cols-12 lg:gap-5">
          <div className="lg:col-span-7 space-y-4">
            <div
              role="tablist"
              aria-label="Match feed and scorecard"
              onKeyDown={(e) =>
                handleTabKeyDown(
                  e,
                  ["live", "scorecard", "real"],
                  leftTab,
                  setLeftTab
                )
              }
              className="flex border-b border-line bg-card rounded-t-xl px-2"
            >
              {(
                [
                  { id: "live", label: "Live Commentary" },
                  { id: "scorecard", label: "Full Scorecard" },
                  { id: "real", label: "Real World Scores" },
                ] as const
              ).map((tab) => {
                const selected = leftTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`desk-left-${tab.id}`}
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setLeftTab(tab.id)}
                    className={`kb-tab min-h-[44px] px-4 text-xs font-semibold ${
                      selected ? "text-turf" : "text-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-left-live"
              hidden={leftTab !== "live"}
            >
              <BallFeed balls={balls} summaries={summaries} loading={loading} />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-left-scorecard"
              hidden={leftTab !== "scorecard"}
            >
              <ScorecardView scorecard={scorecard} />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-left-real"
              hidden={leftTab !== "real"}
            >
              <RealMatchesPanel />
            </div>
          </div>

          <aside className="lg:col-span-5 space-y-4" aria-label="Fan interactive desk">
            {auth?.user.role === "admin" && (
              <AdminSimPanel matchId={activeMatchId} token={auth.token} />
            )}

            <div
              role="tablist"
              aria-label="Predictions, chat, and Q&A"
              onKeyDown={(e) =>
                handleTabKeyDown(
                  e,
                  ["predict", "chat", "ask"],
                  rightTab,
                  setRightTab
                )
              }
              className="flex border-b border-line bg-card rounded-t-xl px-2"
            >
              {(
                [
                  { id: "predict", label: "Predict & Rank" },
                  { id: "chat", label: "Fan Chat" },
                  { id: "ask", label: "Ask AI" },
                ] as const
              ).map((tab) => {
                const selected = rightTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    id={`desk-right-${tab.id}`}
                    aria-selected={selected}
                    tabIndex={selected ? 0 : -1}
                    onClick={() => setRightTab(tab.id)}
                    className={`kb-tab min-h-[44px] flex-1 px-3 text-xs font-semibold ${
                      selected ? "text-turf" : "text-muted hover:text-ink"
                    }`}
                  >
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-right-predict"
              hidden={rightTab !== "predict"}
            >
              <PredictionsPanel
                matchId={activeMatchId}
                scorecard={scorecard}
                leaderboard={leaderboard}
                myPredictions={myPredictions}
                token={auth?.token || null}
                user={auth?.user || null}
                onRequireAuth={() => setAuthDialogOpen(true)}
                onPredictionSubmitted={(pred) =>
                  setMyPredictions((prev) => [...prev, pred])
                }
              />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-right-chat"
              hidden={rightTab !== "chat"}
            >
              <FanChatPanel
                matchId={activeMatchId}
                messages={chatMessages}
                token={auth?.token || null}
                user={auth?.user || null}
                onRequireAuth={() => setAuthDialogOpen(true)}
                onMessagePosted={(msg) =>
                  setChatMessages((prev) =>
                    prev.some((m) => m.id === msg.id) ? prev : [...prev, msg]
                  )
                }
              />
            </div>

            <div
              role="tabpanel"
              aria-labelledby="desk-right-ask"
              hidden={rightTab !== "ask"}
            >
              <AskMatchPanel matchId={activeMatchId} />
            </div>
          </aside>
        </div>
      </main>

      <footer className="border-t border-line bg-card/70 py-3 text-center text-[11px] text-muted">
        Krikbuzz Live · Real-time WebSocket Match Centre · Offline-ready Scorecard PWA
      </footer>

      <AuthDialog
        open={authDialogOpen}
        onClose={() => setAuthDialogOpen(false)}
        onSuccess={(nextAuth) => {
          saveAuth(nextAuth);
          setAuth(nextAuth);
        }}
      />
    </div>
  );
}
