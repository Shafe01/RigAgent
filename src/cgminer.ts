import net from "net";

export interface MiningMetrics {
  hashrate_ths: number;
  hashrate_hs: number;
  accepted_shares: number;
  rejected_shares: number;
  uptime_sec: number;
  last_share_ts: number;
  est_earnings_24h: number;
  pool_status_code: number;
  raw: any;
}

const SOCKET_TIMEOUT_MS = 10_000; // 10s per attempt
const MAX_RETRIES = 3;
const RETRY_BASE_MS = 2_000; // backoff: 2s, 4s, 8s

// Single TCP attempt
function attemptFetch(host: string, port: number): Promise<MiningMetrics> {
  return new Promise((resolve, reject) => {
    const socket = new net.Socket();
    let dataBuffer = "";
    let settled = false;

    const finish = (fn: () => void) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      fn();
    };

    socket.setTimeout(SOCKET_TIMEOUT_MS);

    socket.connect(port, host, () => {
      socket.write(JSON.stringify({ command: "summary" }));
    });

    socket.on("data", (chunk) => {
      dataBuffer += chunk.toString();
    });

    socket.on("end", () => {
      finish(() => {
        try {
          const cleaned = dataBuffer.replace(/\0/g, "").trim();
          const parsed = JSON.parse(cleaned);
          const summary = parsed?.SUMMARY?.[0];

          const mhs = Number(summary?.["MHS 5s"] || 0);
          const ghs = mhs / 1000;
          const ths = ghs / 1000;
          const hs = ghs * 1_000_000_000;

          resolve({
            hashrate_ths: Number(ths.toFixed(6)),
            hashrate_hs: Number(hs.toFixed(0)),
            accepted_shares: Number(summary?.Accepted || 0),
            rejected_shares: Number(summary?.Rejected || 0),
            uptime_sec: Number(summary?.Elapsed || 0),
            last_share_ts: Date.now(),
            est_earnings_24h: 0,
            pool_status_code: ths > 0 ? 200 : 503,
            raw: parsed,
          });
        } catch {
          reject(new Error("Invalid CGMiner response: failed to parse JSON"));
        }
      });
    });

    socket.on("timeout", () => {
      finish(() =>
        reject(new Error(`Connection timed out after ${SOCKET_TIMEOUT_MS}ms`)),
      );
    });

    socket.on("error", (err) => {
      finish(() => reject(err));
    });
  });
}

function sleep(ms: number): Promise<void> {
  return new Promise((res) => setTimeout(res, ms));
}

export class CgminerClient {
  constructor(
    private host: string = "127.0.0.1",
    private port: number = 4028,
  ) {}

  // Reconnection logic
  async fetchMetrics(): Promise<MiningMetrics> {
    let lastError: Error = new Error("Unknown error");

    for (let attempt = 1; attempt <= MAX_RETRIES; attempt++) {
      try {
        return await attemptFetch(this.host, this.port);
      } catch (err: any) {
        lastError = err;

        if (attempt < MAX_RETRIES) {
          const waitMs = RETRY_BASE_MS * Math.pow(2, attempt - 1); // 2s, 4s, 8s
          console.warn(
            `[WARN] CGMiner attempt ${attempt}/${MAX_RETRIES} failed: ${err.message}. Retrying in ${waitMs}ms...`,
          );
          await sleep(waitMs);
        }
      }
    }

    throw new Error(
      `CGMiner unreachable after ${MAX_RETRIES} attempts: ${lastError.message}`,
    );
  }
}
