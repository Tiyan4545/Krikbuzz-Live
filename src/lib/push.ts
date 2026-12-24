import webpush from "web-push";
import { ensureDb } from "./db";
import { env } from "./env";
import type { BallRecord, MatchRecord } from "./types";

interface VapidState {
  publicKey: string;
  privateKey: string;
  configured: boolean;
}

const g = globalThis as unknown as { __krikbuzzVapid?: VapidState };

export function getVapidKeys(): VapidState {
  if (g.__krikbuzzVapid) return g.__krikbuzzVapid;

  let publicKey = env.vapidPublicKey;
  let privateKey = env.vapidPrivateKey;
  if (!publicKey || !privateKey) {
    const generated = webpush.generateVAPIDKeys();
    publicKey = generated.publicKey;
    privateKey = generated.privateKey;
  }

  webpush.setVapidDetails(env.vapidSubject, publicKey, privateKey);
  g.__krikbuzzVapid = { publicKey, privateKey, configured: true };
  return g.__krikbuzzVapid;
}

export async function savePushSubscription(params: {
  userId: string | null;
  endpoint: string;
  keys: Record<string, string>;
}): Promise<void> {
  const prisma = await ensureDb();
  await prisma.pushSubscription.upsert({
    where: { endpoint: params.endpoint },
    update: {
      userId: params.userId ?? undefined,
      keys: params.keys,
    },
    create: {
      userId: params.userId,
      endpoint: params.endpoint,
      keys: params.keys,
    },
  });
}

export async function sendWicketPushNotifications(
  match: MatchRecord,
  ball: BallRecord
): Promise<void> {
  try {
    getVapidKeys();
    const prisma = await ensureDb();
    const subs = await prisma.pushSubscription.findMany();
    if (subs.length === 0) return;

    const payload = JSON.stringify({
      title: `WICKET! ${match.teamAShort} vs ${match.teamBShort}`,
      body: `${ball.batsman} is out (${ball.wicketType || "wicket"}) · ${ball.teamScore}/${ball.teamWickets} (${ball.displayOver})`,
      matchId: match.id,
      seq: ball.seq,
    });

    await Promise.allSettled(
      subs.map(async (sub) => {
        try {
          await webpush.sendNotification(
            {
              endpoint: sub.endpoint,
              keys: sub.keys as { p256dh: string; auth: string },
            },
            payload
          );
        } catch (err: unknown) {
          const status = (err as { statusCode?: number })?.statusCode;
          if (status === 404 || status === 410) {
            await prisma.pushSubscription.delete({
              where: { endpoint: sub.endpoint },
            });
          }
        }
      })
    );
  } catch {
    // Never let push delivery errors affect live match flow
  }
}
