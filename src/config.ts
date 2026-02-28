import fs from "fs";
import path from "path";

export interface AgentConfig {
  backend_url: string;
  monitor_id: string;
  monitor_secret: string;
  machine_id: string;
  operator_wallet: string;
  pool_type: string;
  heartbeat_interval_sec?: number;

  miner: {
    type: "cgminer";
    host?: string;
    port?: number;
    poll_method?: "tcp";
  };
}

export function loadConfig(configPath: string): AgentConfig {
  const resolved = path.isAbsolute(configPath)
    ? configPath
    : path.resolve(__dirname, "..", configPath);

  if (!fs.existsSync(resolved)) {
    throw new Error(`Config file not found: ${resolved}`);
  }

  const raw = fs.readFileSync(resolved, "utf-8");
  return JSON.parse(raw) as AgentConfig;
}
