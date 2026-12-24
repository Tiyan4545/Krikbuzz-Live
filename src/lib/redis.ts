import Redis from "ioredis";
import { env } from "./env";
import { EmbeddedRespBroker } from "./embedded-redis";
import type { WsOutboundEvent } from "./types";

interface RedisState {
  broker: EmbeddedRespBroker | null;
  url: string | null;
  pub: Redis | null;
  sub: Redis | null;
  cmd: Redis | null;
  initPromise: Promise<{ pub: Redis; sub: Redis; cmd: Redis; url: string }> | null;
}

const g = globalThis as unknown as { __krikbuzzRedis?: RedisState };
if (!g.__krikbuzzRedis) {
  g.__krikbuzzRedis = {
    broker: null,
    url: null,
    pub: null,
    sub: null,
    cmd: null,
    initPromise: null,
  };
}
const state = g.__krikbuzzRedis;

export function matchChannel(matchId: string): string {
  return `krikbuzz:match:${matchId}`;
}

export async function getRedisClients(): Promise<{
  pub: Redis;
  sub: Redis;
  cmd: Redis;
  url: string;
}> {
  if (state.pub && state.sub && state.cmd && state.url) {
    return {
      pub: state.pub,
      sub: state.sub,
      cmd: state.cmd,
      url: state.url,
    };
  }
  if (state.initPromise) return state.initPromise;

  state.initPromise = (async () => {
    let url = env.redisUrl.trim();
    if (!url) {
      if (!state.broker) {
        state.broker = new EmbeddedRespBroker();
      }
      url = await state.broker.start();
    }

    const opts = {
      maxRetriesPerRequest: 3,
      enableReadyCheck: true,
      lazyConnect: true,
    };

    const pub = new Redis(url, opts);
    const sub = new Redis(url, opts);
    const cmd = new Redis(url, opts);

    await Promise.all([pub.connect(), sub.connect(), cmd.connect()]);

    state.url = url;
    state.pub = pub;
    state.sub = sub;
    state.cmd = cmd;
    return { pub, sub, cmd, url };
  })();

  try {
    return await state.initPromise;
  } catch (err) {
    state.initPromise = null;
    throw err;
  }
}

export async function publishMatchEvent(
  matchId: string,
  event: WsOutboundEvent
): Promise<void> {
  const { pub } = await getRedisClients();
  await pub.publish(matchChannel(matchId), JSON.stringify(event));
}

export async function checkChatRateLimit(
  matchId: string,
  userId: string,
  limit = 5,
  windowMs = 10_000
): Promise<{ allowed: boolean; count: number; retryAfterSeconds: number }> {
  const { cmd } = await getRedisClients();
  const key = `ratelimit:chat:${matchId}:${userId}`;
  const now = Date.now();
  const windowStart = now - windowMs;

  await cmd.zremrangebyscore(key, "-inf", windowStart);
  const count = await cmd.zcard(key);
  if (count >= limit) {
    return {
      allowed: false,
      count,
      retryAfterSeconds: Math.ceil(windowMs / 1000),
    };
  }

  const member = `${now}-${Math.random().toString(36).slice(2, 8)}`;
  await cmd.zadd(key, now, member);
  await cmd.expire(key, Math.ceil(windowMs / 1000) + 2);

  return { allowed: true, count: count + 1, retryAfterSeconds: 0 };
}

export async function acquireOrRenewSimulatorLock(
  matchId: string,
  instanceId: string,
  ttlMs = 8000
): Promise<boolean> {
  const { cmd } = await getRedisClients();
  const key = `sim:lock:${matchId}`;
  const current = await cmd.get(key);
  if (current === instanceId) {
    await cmd.set(key, instanceId, "PX", ttlMs);
    return true;
  }
  const acquired = await cmd.set(key, instanceId, "PX", ttlMs, "NX");
  return acquired === "OK";
}

export async function closeRedisClients(): Promise<void> {
  const clients = [state.pub, state.sub, state.cmd].filter(Boolean) as Redis[];
  for (const c of clients) {
    try {
      await c.quit();
    } catch {
      c.disconnect();
    }
  }
  state.pub = null;
  state.sub = null;
  state.cmd = null;
  state.url = null;
  state.initPromise = null;
  if (state.broker) {
    await state.broker.stop();
    state.broker = null;
  }
}
