import "./src/lib/next-bootstrap";
import http from "node:http";
import next from "next";
import { env } from "./src/lib/env";
import { ensureDb } from "./src/lib/db";
import { getRedisClients } from "./src/lib/redis";
import { handleWsUpgrade } from "./src/lib/ws-hub";
import { startDemoSimulator } from "./src/lib/simulator";

const dev = env.nodeEnv !== "production";

async function main() {
  await ensureDb();
  await getRedisClients();

  const app = next({ dev, hostname: "0.0.0.0", port: env.port });
  const handle = app.getRequestHandler();
  await app.prepare();

  const server = http.createServer((req, res) => {
    void handle(req, res);
  });

  server.on("upgrade", (req, socket, head) => {
    const handled = handleWsUpgrade(req, socket, head);
    if (!handled) {
      // Let Next.js handle HMR /_next/webpack-hmr in dev, or destroy unknown upgrades
      if (dev && req.url?.startsWith("/_next/")) {
        return;
      }
      socket.destroy();
    }
  });

  startDemoSimulator(2800);

  server.listen(env.port, "0.0.0.0", () => {
    console.log(
      `[krikbuzz] instance=${env.instanceId} listening on http://localhost:${env.port} (WS at /ws)`
    );
  });
}

main().catch((err) => {
  console.error("[krikbuzz] Fatal startup error:", err);
  process.exit(1);
});
