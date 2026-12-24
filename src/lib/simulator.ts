import { env } from "./env";
import { ingestDelivery } from "./match-engine";
import { acquireOrRenewSimulatorLock } from "./redis";

interface SimState {
  timer: NodeJS.Timeout | null;
  ticking: boolean;
}

const g = globalThis as unknown as { __krikbuzzSim?: SimState };
if (!g.__krikbuzzSim) {
  g.__krikbuzzSim = { timer: null, ticking: false };
}

export function startDemoSimulator(intervalMs = 2800): void {
  if (g.__krikbuzzSim!.timer) return;

  const tick = async () => {
    if (g.__krikbuzzSim!.ticking) return;
    g.__krikbuzzSim!.ticking = true;
    try {
      const isLeader = await acquireOrRenewSimulatorLock(
        "demo",
        env.instanceId,
        8000
      );
      if (isLeader) {
        await ingestDelivery("demo");
      }
    } catch (err) {
      console.error("[simulator] tick error:", err);
    } finally {
      g.__krikbuzzSim!.ticking = false;
    }
  };

  // Emit first ball promptly so the demo match is immediately alive
  setTimeout(() => {
    void tick();
  }, 1200);

  g.__krikbuzzSim!.timer = setInterval(() => {
    void tick();
  }, intervalMs);
}

export function stopDemoSimulator(): void {
  if (g.__krikbuzzSim?.timer) {
    clearInterval(g.__krikbuzzSim.timer);
    g.__krikbuzzSim.timer = null;
  }
}
