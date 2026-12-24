import { env } from "./env";
import { getRedisClients } from "./redis";

export interface RealMatchTeamInfo {
  name: string;
  shortname: string;
  img?: string;
}

export interface RealMatchScore {
  r: number;
  w: number;
  o: number;
  inning: string;
}

export interface RealMatchItem {
  id: string;
  name: string;
  matchType: string;
  status: string;
  venue: string;
  date: string;
  dateTimeGMT?: string;
  teams: string[];
  teamInfo?: RealMatchTeamInfo[];
  score: RealMatchScore[];
  matchStarted: boolean;
  matchEnded: boolean;
  fantasyEnabled?: boolean;
}

export interface RealMatchesResponse {
  matches: RealMatchItem[];
  cachedAt: string;
  fromCache: boolean;
  configured: boolean;
}

const CACHE_KEY_CURRENT = "cricapi:currentMatches:v1";
const CACHE_TTL_SEC = 1200; // 20 minutes -> keeps free 100 hits/day safe

export async function getRealCurrentMatches(): Promise<RealMatchesResponse> {
  if (!env.cricketApiKey) {
    return {
      matches: [],
      cachedAt: new Date().toISOString(),
      fromCache: false,
      configured: false,
    };
  }

  try {
    const { cmd } = await getRedisClients();
    const cachedRaw = await cmd.get(CACHE_KEY_CURRENT);
    if (cachedRaw) {
      const parsed = JSON.parse(cachedRaw) as {
        matches: RealMatchItem[];
        cachedAt: string;
      };
      return {
        matches: parsed.matches,
        cachedAt: parsed.cachedAt,
        fromCache: true,
        configured: true,
      };
    }
  } catch {
    // proceed to upstream fetch if Redis cache unavailable
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);

  try {
    const url = `https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(
      env.cricketApiKey
    )}&offset=0`;
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      return {
        matches: [],
        cachedAt: new Date().toISOString(),
        fromCache: false,
        configured: true,
      };
    }
    const json = (await res.json()) as {
      status?: string;
      data?: RealMatchItem[];
    };

    const rawMatches = Array.isArray(json.data) ? json.data : [];
    // Sort live/ongoing matches first, then most recent completed matches
    const sorted = [...rawMatches]
      .sort((a, b) => {
        const aLive = a.matchStarted && !a.matchEnded ? 1 : 0;
        const bLive = b.matchStarted && !b.matchEnded ? 1 : 0;
        if (aLive !== bLive) return bLive - aLive;
        return (b.dateTimeGMT || b.date || "").localeCompare(
          a.dateTimeGMT || a.date || ""
        );
      })
      .slice(0, 20);

    const payload = {
      matches: sorted,
      cachedAt: new Date().toISOString(),
    };

    try {
      const { cmd } = await getRedisClients();
      await cmd.set(
        CACHE_KEY_CURRENT,
        JSON.stringify(payload),
        "EX",
        CACHE_TTL_SEC
      );
    } catch {
      // ignore cache write failures
    }

    return {
      ...payload,
      fromCache: false,
      configured: true,
    };
  } catch {
    return {
      matches: [],
      cachedAt: new Date().toISOString(),
      fromCache: false,
      configured: true,
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function getRealMatchScorecard(
  id: string
): Promise<{ data: unknown; fromCache: boolean } | null> {
  if (!env.cricketApiKey || !id) return null;

  const cacheKey = `cricapi:scorecard:v1:${id}`;
  try {
    const { cmd } = await getRedisClients();
    const cached = await cmd.get(cacheKey);
    if (cached) {
      return { data: JSON.parse(cached), fromCache: true };
    }
  } catch {
    // ignore cache read error
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 7000);
  try {
    // Prefer match_scorecard if fantasyEnabled, else match_info
    const endpoint = `https://api.cricapi.com/v1/match_scorecard?apikey=${encodeURIComponent(
      env.cricketApiKey
    )}&id=${encodeURIComponent(id)}`;
    const res = await fetch(endpoint, { signal: controller.signal });
    if (!res.ok) return null;
    const json = (await res.json()) as { status?: string; data?: unknown };
    if (json.status !== "success" || !json.data) {
      // Fallback to match_info
      const infoRes = await fetch(
        `https://api.cricapi.com/v1/match_info?apikey=${encodeURIComponent(
          env.cricketApiKey
        )}&id=${encodeURIComponent(id)}`
      );
      if (!infoRes.ok) return null;
      const infoJson = (await infoRes.json()) as { status?: string; data?: unknown };
      if (!infoJson.data) return null;
      try {
        const { cmd } = await getRedisClients();
        await cmd.set(cacheKey, JSON.stringify(infoJson.data), "EX", CACHE_TTL_SEC);
      } catch {}
      return { data: infoJson.data, fromCache: false };
    }

    try {
      const { cmd } = await getRedisClients();
      await cmd.set(cacheKey, JSON.stringify(json.data), "EX", CACHE_TTL_SEC);
    } catch {}
    return { data: json.data, fromCache: false };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
