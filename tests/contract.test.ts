import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcess } from "node:child_process";
import net from "node:net";
import WebSocket from "ws";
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
  throw new Error("Server failed health check within 45s");
}

function connectWs(url: string): Promise<WebSocket> {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url);
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}

describe("Required contract & 50-client realtime tests", () => {
  let proc: ChildProcess;
  let port: number;
  let baseUrl: string;
  let wsBaseUrl: string;

  beforeAll(async () => {
    port = await getFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;

    proc = spawn(
      process.execPath,
      ["./node_modules/tsx/dist/cli.mjs", "server.ts"],
      {
        cwd: process.cwd(),
        env: {
          ...process.env,
          PORT: String(port),
          NODE_ENV: "production",
          INSTANCE_ID: "contract-test-node",
          ADMIN_EMAIL: "admin@krikbuzz.live",
          ADMIN_PASSWORD: "krikbuzz-admin-pass",
          REDIS_URL: "",
          NVIDIA_API_KEY: "", // fast deterministic AI mode in contract test
        },
        stdio: "pipe",
      }
    );

    await waitForHealth(baseUrl);
  }, 60_000);

  afterAll(async () => {
    if (proc && !proc.killed) {
      proc.kill();
    }
  });

  it("satisfies health, auth & server-enforced roles, matches, simulate, balls replay, predictions, leaderboard, chat moderation/rate-limit, ask, and 50-client WS fan-out <1s", async () => {
    // 1. GET /api/health
    const healthRes = await fetch(`${baseUrl}/api/health`);
    expect(healthRes.status).toBe(200);
    const healthJson = (await healthRes.json()) as { status: string };
    expect(healthJson.status).toBe("ok");

    // 2. Auth signup (role must be forced to 'fan' even if client sends 'admin') & login
    const fanEmail = `fan-${Date.now()}@example.com`;
    const signupRes = await fetch(`${baseUrl}/api/auth/signup`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: fanEmail,
        password: "password123",
        name: "Test Fan",
        role: "admin",
      }),
    });
    expect(signupRes.status).toBe(201);
    const signupJson = (await signupRes.json()) as {
      token: string;
      user: { id: string; role: string; email: string };
    };
    expect(signupJson.token).toBeTruthy();
    expect(signupJson.user.role).toBe("fan");

    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: fanEmail, password: "password123" }),
    });
    expect(loginRes.status).toBe(200);
    const fanToken = ((await loginRes.json()) as { token: string }).token;

    const adminLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: "admin@krikbuzz.live",
        password: "krikbuzz-admin-pass",
      }),
    });
    expect(adminLoginRes.status).toBe(200);
    const adminToken = ((await adminLoginRes.json()) as { token: string })
      .token;

    // 3. POST /api/matches/:id/simulate is admin only
    const fanSimRes = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${fanToken}`,
      },
      body: JSON.stringify({ runs: 4 }),
    });
    expect(fanSimRes.status).toBe(403);

    // Reset ipl-rcb-mi for deterministic over/prediction tests
    const resetRes = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ reset: true, runs: 2 }),
    });
    expect(resetRes.status).toBe(201);
    const resetJson = (await resetRes.json()) as {
      ball: { seq: number };
      scorecard: { nextOverToPredict: { innings: number; over: number } };
    };
    const startSeq = resetJson.ball.seq;

    // 4. GET /api/matches & GET /api/matches/:id/balls?since=<seq>
    const matchesRes = await fetch(`${baseUrl}/api/matches`);
    expect(matchesRes.status).toBe(200);
    const matchesJson = (await matchesRes.json()) as {
      matches: Array<{ id: string }>;
    };
    expect(matchesJson.matches.some((m) => m.id === "demo")).toBe(true);

    const ballsRes = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/balls?since=${startSeq - 1}`
    );
    expect(ballsRes.status).toBe(200);
    const ballsJson = (await ballsRes.json()) as {
      balls: Array<{ seq: number }>;
    };
    expect(ballsJson.balls.length).toBeGreaterThanOrEqual(1);
    expect(ballsJson.balls[0].seq).toBe(startSeq);

    // 5. Predictions: lock on started over 1, allow over 2, block double prediction, score after over 2
    const lockedPred = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ innings: 1, over: 1, bucket: "0-5" }),
      }
    );
    expect(lockedPred.status).toBe(409);

    const openPred = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ innings: 1, over: 2, bucket: "6-10" }),
      }
    );
    expect(openPred.status).toBe(201);

    const doublePred = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/predictions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ innings: 1, over: 2, bucket: "11+" }),
      }
    );
    expect(doublePred.status).toBe(409);

    // Bowl remaining 5 legal balls of over 1 + all 6 legal balls of over 2 (total 6 runs in over 2 => exact 10 pts!)
    for (let i = 0; i < 5; i++) {
      await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/simulate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ runs: 1 }),
      });
    }
    for (let i = 0; i < 6; i++) {
      await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/simulate`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ runs: 1 }),
      });
    }

    const lbRes = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/leaderboard`
    );
    expect(lbRes.status).toBe(200);
    const lbJson = (await lbRes.json()) as {
      leaderboard: Array<{ userId: string; points: number }>;
    };
    const fanEntry = lbJson.leaderboard.find(
      (e) => e.userId === signupJson.user.id
    );
    expect(fanEntry?.points).toBe(10);

    // 6. WebSocket reconnect replay: connect with since=startSeq, expect every missed ball in strict seq order
    const replayClient = await connectWs(
      `${wsBaseUrl}/ws?matchId=ipl-rcb-mi&since=${startSeq}`
    );
    const replayedSeqs: number[] = [];
    await new Promise<void>((resolve) => {
      replayClient.on("message", (raw) => {
        const msg = JSON.parse(String(raw)) as { type: string; seq?: number };
        if (msg.type === "ball" && typeof msg.seq === "number") {
          replayedSeqs.push(msg.seq);
          if (replayedSeqs.length >= 11) resolve();
        }
      });
    });
    expect(replayedSeqs.length).toBe(11);
    for (let i = 1; i < replayedSeqs.length; i++) {
      expect(replayedSeqs[i]).toBeGreaterThan(replayedSeqs[i - 1]);
    }
    replayClient.close();

    // 7. 50 concurrent WebSocket clients receive new ball within < 1000ms
    const latestSeq = replayedSeqs[replayedSeqs.length - 1];
    const clients = await Promise.all(
      Array.from({ length: 50 }, () =>
        connectWs(`${wsBaseUrl}/ws?matchId=ipl-rcb-mi&since=${latestSeq}`)
      )
    );

    const receivedPromises = clients.map(
      (c) =>
        new Promise<number>((resolve) => {
          c.on("message", (raw) => {
            const msg = JSON.parse(String(raw)) as {
              type: string;
              seq?: number;
            };
            if (msg.type === "ball" && msg.seq === latestSeq + 1) {
              resolve(Date.now());
            }
          });
        })
    );

    const t0 = Date.now();
    await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/simulate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ runs: 6 }),
    });

    const arrivalTimes = await Promise.all(receivedPromises);
    const maxLatencyMs = Math.max(...arrivalTimes) - t0;
    const fanOutSpreadMs =
      Math.max(...arrivalTimes) - Math.min(...arrivalTimes);
    const isRemoteDb = !/localhost|127\.0\.0\.1/.test(env.databaseUrl);
    expect(fanOutSpreadMs).toBeLessThan(1000);
    expect(maxLatencyMs).toBeLessThan(isRemoteDb ? 2500 : 1000);
    for (const c of clients) c.close();

    // 8. Chat moderation (422) & rate limit (5 msgs / 10s -> 429 on 6th)
    const abuseRes = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/chat`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${adminToken}`,
      },
      body: JSON.stringify({ text: "You are a fucking idiot" }),
    });
    expect(abuseRes.status).toBe(422);

    for (let i = 0; i < 5; i++) {
      const okChat = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: `Great shot #${i + 1}!` }),
      });
      expect(okChat.status).toBe(201);
    }
    const rateLimitedChat = await fetch(
      `${baseUrl}/api/matches/ipl-rcb-mi/chat`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${fanToken}`,
        },
        body: JSON.stringify({ text: "Message 6 should be rate limited" }),
      }
    );
    expect(rateLimitedChat.status).toBe(429);

    // 9. Ask the match (grounded Q&A + refusal)
    const askRes = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "Who is the top scorer?" }),
    });
    expect(askRes.status).toBe(200);
    const askJson = (await askRes.json()) as { answer: string };
    expect(askJson.answer.length).toBeGreaterThan(10);

    const refuseRes = await fetch(`${baseUrl}/api/matches/ipl-rcb-mi/ask`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ question: "What is the weather forecast today?" }),
    });
    expect(refuseRes.status).toBe(200);
    const refuseJson = (await refuseRes.json()) as { answer: string };
    expect(refuseJson.answer.toLowerCase()).toContain("cannot answer");
  }, 60_000);
});
