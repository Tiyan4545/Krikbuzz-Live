import fs from "node:fs";
import path from "node:path";

let loaded = false;

function loadDotEnvOnce() {
  if (loaded) return;
  loaded = true;
  const envPath = path.resolve(process.cwd(), ".env");
  if (!fs.existsSync(envPath)) return;
  const raw = fs.readFileSync(envPath, "utf8");
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const eqIdx = trimmed.indexOf("=");
    if (eqIdx === -1) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    let val = trimmed.slice(eqIdx + 1).trim();
    if (
      (val.startsWith('"') && val.endsWith('"')) ||
      (val.startsWith("'") && val.endsWith("'"))
    ) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnvOnce();

export const env = {
  port: Number(process.env.PORT || 3000),
  nodeEnv: process.env.NODE_ENV || "development",
  instanceId:
    process.env.INSTANCE_ID ||
    `krikbuzz-${process.pid}-${Math.random().toString(36).slice(2, 6)}`,
  databaseUrl:
    process.env.DATABASE_URL ||
    "postgresql://postgres@localhost:5432/krikbuzz_live",
  redisUrl: process.env.REDIS_URL || "",
  jwtSecret: process.env.JWT_SECRET || "krikbuzz-live-dev-secret-change-me",
  adminEmail: process.env.ADMIN_EMAIL || "admin@krikbuzz.live",
  adminPassword: process.env.ADMIN_PASSWORD || "krikbuzz-admin-pass",
  nvidiaApiKey: process.env.NVIDIA_API_KEY || "",
  llmBaseUrl:
    process.env.LLM_BASE_URL || "https://integrate.api.nvidia.com/v1",
  llmModel: process.env.LLM_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b",
  llmSummaryModel:
    process.env.LLM_SUMMARY_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b",
  llmModerationModel:
    process.env.LLM_MODERATION_MODEL || "nvidia/nemotron-3.5-lightning-30b-a3b",
  vapidPublicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY || "",
  vapidPrivateKey: process.env.VAPID_PRIVATE_KEY || "",
  vapidSubject: process.env.VAPID_SUBJECT || "mailto:admin@krikbuzz.live",
  smtpHost: process.env.SMTP_HOST || "smtp.gmail.com",
  smtpPort: Number(process.env.SMTP_PORT || 465),
  smtpUser: process.env.SMTP_USER || "",
  smtpPass: process.env.SMTP_PASS || "",
  smtpFrom: process.env.SMTP_FROM || process.env.SMTP_USER || "",
  cricketApiKey: process.env.CRICKET_API_KEY || "",
};
