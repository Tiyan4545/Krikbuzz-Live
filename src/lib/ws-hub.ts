import type { IncomingMessage } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer } from "ws";
import { getBallsSince } from "./db";
import { getRedisClients, matchChannel } from "./redis";
import type { WsOutboundEvent } from "./types";

interface ClientEntry {
  ws: WebSocket;
  matchId: string;
  lastSentSeq: number;
  replaying: boolean;
  buffer: WsOutboundEvent[];
}

interface HubState {
  wss: WebSocketServer | null;
  clientsByMatch: Map<string, Set<ClientEntry>>;
  subscribedChannels: Set<string>;
  redisListenerBound: boolean;
}

const g = globalThis as unknown as { __krikbuzzWsHub?: HubState };
if (!g.__krikbuzzWsHub) {
  g.__krikbuzzWsHub = {
    wss: null,
    clientsByMatch: new Map(),
    subscribedChannels: new Set(),
    redisListenerBound: false,
  };
}
const hub = g.__krikbuzzWsHub;

function sendJson(ws: WebSocket, payload: WsOutboundEvent) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function deliverToClient(client: ClientEntry, event: WsOutboundEvent) {
  if (client.replaying) {
    client.buffer.push(event);
    return;
  }
  if (event.type === "ball") {
    if (event.seq <= client.lastSentSeq) return;
    client.lastSentSeq = event.seq;
  }
  sendJson(client.ws, event);
}

async function ensureRedisChannelSubscription(matchId: string) {
  const { sub } = await getRedisClients();

  if (!hub.redisListenerBound) {
    hub.redisListenerBound = true;
    sub.on("message", (channel: string, message: string) => {
      if (!channel.startsWith("krikbuzz:match:")) return;
      const targetMatchId = channel.slice("krikbuzz:match:".length);
      const clients = hub.clientsByMatch.get(targetMatchId);
      if (!clients || clients.size === 0) return;

      try {
        const event = JSON.parse(message) as WsOutboundEvent;
        for (const client of clients) {
          deliverToClient(client, event);
        }
      } catch {
        // ignore malformed payload
      }
    });
  }

  const ch = matchChannel(matchId);
  if (!hub.subscribedChannels.has(ch)) {
    hub.subscribedChannels.add(ch);
    await sub.subscribe(ch);
  }
}

export function getOrCreateWsServer(): WebSocketServer {
  if (hub.wss) return hub.wss;

  const wss = new WebSocketServer({ noServer: true });
  hub.wss = wss;

  wss.on("connection", async (ws: WebSocket, req: IncomingMessage) => {
    const reqUrl = new URL(req.url || "/ws", "http://localhost");
    const matchId = reqUrl.searchParams.get("matchId") || "demo";
    const rawSince = reqUrl.searchParams.get("since");
    const parsedSince =
      rawSince !== null && rawSince !== "" ? Number(rawSince) : 0;
    const sinceSeq = Number.isFinite(parsedSince) ? parsedSince : 0;

    const entry: ClientEntry = {
      ws,
      matchId,
      lastSentSeq: sinceSeq,
      replaying: true,
      buffer: [],
    };

    if (!hub.clientsByMatch.has(matchId)) {
      hub.clientsByMatch.set(matchId, new Set());
    }
    hub.clientsByMatch.get(matchId)!.add(entry);

    ws.on("close", () => {
      hub.clientsByMatch.get(matchId)?.delete(entry);
    });
    ws.on("error", () => {
      hub.clientsByMatch.get(matchId)?.delete(entry);
    });

    try {
      // Subscribe to live Redis channel BEFORE querying missed balls so zero balls
      // can slip between DB replay and live streaming.
      await ensureRedisChannelSubscription(matchId);

      const missedBalls = await getBallsSince(matchId, sinceSeq);
      for (const ball of missedBalls) {
        if (ws.readyState !== WebSocket.OPEN) break;
        if (ball.seq <= entry.lastSentSeq) continue;

        // Build lightweight scorecard snapshot on each replayed ball
        const event: WsOutboundEvent = {
          type: "ball",
          seq: ball.seq,
          matchId,
          ball,
          replayed: true,
          scorecard: {
            match: {
              id: matchId,
              title: "",
              teamA: "",
              teamB: "",
              teamAShort: "",
              teamBShort: "",
              oversPerInnings: 5,
              status: "live",
              currentInnings: ball.innings,
              cycleNumber: ball.cycleNumber,
              venue: "",
            },
            currentInnings: ball.innings,
            runs: ball.teamScore,
            wickets: ball.teamWickets,
            legalBalls: 0,
            overs: ball.displayOver,
            runRate: "0.00",
            target: null,
            requiredRunRate: null,
            statusText: "",
            thisOver: [],
            currentStriker: ball.batsman,
            currentNonStriker: ball.nonStriker,
            currentBowler: ball.bowler,
            nextOverToPredict: null,
            inningsCards: [],
            lastSeq: ball.seq,
          },
        };
        sendJson(ws, event);
        entry.lastSentSeq = ball.seq;
      }

      // Flush any live events buffered during DB replay, deduplicated by seq
      entry.replaying = false;
      for (const buffered of entry.buffer) {
        deliverToClient(entry, buffered);
      }
      entry.buffer = [];
    } catch {
      entry.replaying = false;
      entry.buffer = [];
    }
  });

  return wss;
}

export function handleWsUpgrade(
  req: IncomingMessage,
  socket: Duplex,
  head: Buffer
): boolean {
  const urlPath = (req.url || "").split("?")[0];
  if (urlPath !== "/ws") return false;

  const wss = getOrCreateWsServer();
  wss.handleUpgrade(req, socket, head, (ws) => {
    wss.emit("connection", ws, req);
  });
  return true;
}

export function getConnectedClientCount(matchId?: string): number {
  if (matchId) return hub.clientsByMatch.get(matchId)?.size || 0;
  let total = 0;
  for (const set of hub.clientsByMatch.values()) total += set.size;
  return total;
}
