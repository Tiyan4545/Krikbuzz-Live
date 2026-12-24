import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import WebSocket from "ws";
import { EmbeddedRespBroker } from "../src/lib/embedded-redis";
import { env } from "../src/lib/env";

async function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address() as net.AddressInfo;
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(baseUrl: string) {
  const deadline = Date.now() + 45_000;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 400));
  }
  throw new Error(`Instance at ${baseUrl} failed health check`);
}

describe("G1: 2-instance WebSocket scaling via Redis Pub/Sub", () => {
  let broker: EmbeddedRespBroker;
  let redisUrl: string;
  let proc1: ChildProcess;
  let proc2: ChildProcess;
  let port1: number;
  let port2: number;

  beforeAll(async () => {
    broker = new EmbeddedRespBroker();
    redisUrl = await broker.start();
    port1 = await getFreePort();
    port2 = await getFreePort();

    const commonEnv: NodeJS.ProcessEnv = {
      ...process.env,
      NODE_ENV: "production",
      REDIS_URL: redisUrl,
      ADMIN_EMAIL: "admin@krikbuzz.live",
      ADMIN_PASSWORD: "krikbuzz-admin-pass",
      NVIDIA_API_KEY: "",
    };

    proc1 = spawn(
      process.execPath,
      ["./node_modules/tsx/dist/cli.mjs", "server.ts"],
      {
        cwd: process.cwd(),
        env: { ...commonEnv, PORT: String(port1), INSTANCE_ID: "ws-node-1" },
        stdio: "pipe",
      }
    );
    proc2 = spawn(
      process.execPath,
      ["./node_modules/tsx/dist/cli.mjs", "server.ts"],
      {
        cwd: process.cwd(),
        env: { ...commonEnv, PORT: String(port2), INSTANCE_ID: "ws-node-2" },
        stdio: "pipe",
      }
    );

    await Promise.all([
      waitForHealth(`http://127.0.0.1:${port1}`),
      waitForHealth(`http://127.0.0.1:${port2}`),
    ]);
  }, 60_000);

  afterAll(async () => {
    if (proc1 && !proc1.killed) proc1.kill();
    if (proc2 && !proc2.killed) proc2.kill();
    await broker.stop();
  });

  it("fans out balls emitted on instance-1 to a WebSocket client connected to instance-2 via Redis Pub/Sub", async () => {
    const loginRes = await fetch(`http://127.0.0.1:${port1}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "admin@krikbuzz.live",
        password: "krikbuzz-admin-pass",
      }),
    });
    const { token } = (await loginRes.json()) as { token: string };

    // Get latest seq on ipl-rcb-mi
    const matchesRes = await fetch(`http://127.0.0.1:${port2}/api/matches`);
    const matchesJson = (await matchesRes.json()) as {
      matches: Array<{ id: string; scorecard: { lastSeq: number } }>;
    };
    const targetMatch = matchesJson.matches.find((m) => m.id === "ipl-rcb-mi")!;
    const currentSeq = targetMatch.scorecard.lastSeq;

    // Connect WS client to instance-2
    const wsOnNode2 = new WebSocket(
      `ws://127.0.0.1:${port2}/ws?matchId=ipl-rcb-mi&since=${currentSeq}`
    );
    await new Promise<void>((resolve, reject) => {
      wsOnNode2.once("open", () => resolve());
      wsOnNode2.once("error", reject);
    });

    const received = new Promise<{ seq: number; latencyMs: number }>(
      (resolve) => {
        const start = Date.now();
        wsOnNode2.on("message", (raw) => {
          const msg = JSON.parse(String(raw)) as {
            type: string;
            seq?: number;
          };
          if (msg.type === "ball" && msg.seq && msg.seq > currentSeq) {
            resolve({ seq: msg.seq, latencyMs: Date.now() - start });
          }
        });
      }
    );

    // Trigger ball on instance-1
    const simRes = await fetch(
      `http://127.0.0.1:${port1}/api/matches/ipl-rcb-mi/simulate`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ runs: 4 }),
      }
    );
    expect(simRes.status).toBe(201);
    const simJson = (await simRes.json()) as { ball: { seq: number } };

    const result = await received;
    const isRemoteDb = !/localhost|127\.0\.0\.1/.test(env.databaseUrl);
    expect(result.seq).toBe(simJson.ball.seq);
    expect(result.latencyMs).toBeLessThan(isRemoteDb ? 2500 : 1000);
    wsOnNode2.close();
  }, 30_000);
});
