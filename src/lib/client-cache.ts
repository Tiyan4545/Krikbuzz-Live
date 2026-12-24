import type {
  AuthUser,
  BallRecord,
  InningsSummaryRecord,
  LeaderboardEntry,
  MatchScorecard,
} from "./types";

const AUTH_KEY = "krikbuzz:auth:v1";
const CACHE_PREFIX = "krikbuzz:match-cache:v1:";

export interface CachedMatchSnapshot {
  scorecard: MatchScorecard;
  balls: BallRecord[];
  summaries: InningsSummaryRecord[];
  leaderboard: LeaderboardEntry[];
  lastSeq: number;
  savedAt: string;
}

export function getApiBase(): string {
  return (process.env.NEXT_PUBLIC_API_URL || "").replace(/\/$/, "");
}

export function getWsUrl(matchId: string, sinceSeq: number): string {
  const configured = process.env.NEXT_PUBLIC_WS_URL;
  if (configured) {
    const base = configured.replace(/\/$/, "");
    const wsPath = base.endsWith("/ws") ? base : `${base}/ws`;
    return `${wsPath}?matchId=${encodeURIComponent(matchId)}&since=${sinceSeq}`;
  }
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  return `${proto}//${window.location.host}/ws?matchId=${encodeURIComponent(
    matchId
  )}&since=${sinceSeq}`;
}

export function loadSavedAuth(): { token: string; user: AuthUser } | null {
  try {
    const raw = localStorage.getItem(AUTH_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { token?: string; user?: AuthUser };
    if (!parsed.token || !parsed.user) return null;
    return { token: parsed.token, user: parsed.user };
  } catch {
    return null;
  }
}

export function saveAuth(auth: { token: string; user: AuthUser } | null) {
  try {
    if (!auth) localStorage.removeItem(AUTH_KEY);
    else localStorage.setItem(AUTH_KEY, JSON.stringify(auth));
  } catch {
    // ignore storage quota errors
  }
}

export function loadMatchSnapshot(
  matchId: string
): CachedMatchSnapshot | null {
  try {
    const raw = localStorage.getItem(`${CACHE_PREFIX}${matchId}`);
    if (!raw) return null;
    return JSON.parse(raw) as CachedMatchSnapshot;
  } catch {
    return null;
  }
}

export function saveMatchSnapshot(
  matchId: string,
  snapshot: CachedMatchSnapshot
) {
  try {
    const trimmed: CachedMatchSnapshot = {
      ...snapshot,
      balls: snapshot.balls.slice(-60),
    };
    localStorage.setItem(`${CACHE_PREFIX}${matchId}`, JSON.stringify(trimmed));
  } catch {
    // ignore storage quota errors
  }
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding)
    .replace(/-/g, "+")
    .replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}
