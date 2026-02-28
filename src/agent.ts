import { loadConfig } from "./config";
import { CgminerClient } from "./cgminer";
import { randomUUID } from "crypto";
import fs from "fs";
import path from "path";

// Logger
const LOG_DIR = path.resolve(__dirname, "..", "logs");
const LOG_FILE = path.join(LOG_DIR, "agent.log");

if (!fs.existsSync(LOG_DIR)) fs.mkdirSync(LOG_DIR, { recursive: true });

function log(level: "INFO" | "ERROR" | "WARN", message: string) {
  const line = `[${new Date().toISOString()}] [${level}] ${message}`;
  console.log(line);
  fs.appendFileSync(LOG_FILE, line + "\n");
}

// Poll
async function poll(
  client: CgminerClient,
  config: ReturnType<typeof loadConfig>,
): Promise<void> {
  try {
    const metrics = await client.fetchMetrics();
    const computed_status = metrics.hashrate_ths > 0 ? "ONLINE" : "OFFLINE";

    const heartbeatBatch = {
      batch_id: randomUUID(),
      timestamp_ms: Date.now(),
      monitor_version: "rig_agent_cgminer_v1",
      payload: {
        heartbeats: [
          {
            machine_id: config.machine_id,
            pool: config.pool_type,
            operator_wallet: config.operator_wallet,
            metrics,
            computed_status,
            received_at: Date.now(),
            source: "rig_agent",
          },
        ],
      },
    };

    log(
      "INFO",
      `Heartbeat OK | status=${computed_status} | hashrate=${metrics.hashrate_ths.toFixed(4)} TH/s | accepted=${metrics.accepted_shares}`,
    );
    console.log(JSON.stringify(heartbeatBatch, null, 2));
  } catch (err: any) {
    log("ERROR", `Poll failed (will retry next interval): ${err.message}`);
  }
}

// Start
async function start() {
  const config = loadConfig("agent_config.json");

  if (config.miner.type !== "cgminer") {
    throw new Error("Only cgminer is supported in Phase 2");
  }

  const client = new CgminerClient(
    config.miner.host ?? "127.0.0.1",
    config.miner.port ?? 4028,
  );

  const intervalSec = config.heartbeat_interval_sec ?? 30;

  log("INFO", "CGMiner Agent starting...");
  log("INFO", `Machine:  ${config.machine_id}`);
  log("INFO", `Wallet:   ${config.operator_wallet}`);
  log("INFO", `Interval: ${intervalSec}s`);
  log(
    "INFO",
    `Miner:    ${config.miner.host ?? "127.0.0.1"}:${config.miner.port ?? 4028}`,
  );
  log("INFO", `Log file: ${LOG_FILE}`);

  await poll(client, config);

  const timer = setInterval(() => poll(client, config), intervalSec * 1000);

  const shutdown = (signal: string) => {
    log("INFO", `Received ${signal} — shutting down agent cleanly.`);
    clearInterval(timer);
    process.exit(0);
  };

  process.on("SIGINT", () => shutdown("SIGINT"));
  process.on("SIGTERM", () => shutdown("SIGTERM"));
}

start().catch((err) => {
  console.error("Fatal error:", err.message);
  process.exit(1);
});
