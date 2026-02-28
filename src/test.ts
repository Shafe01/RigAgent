import net from "net";
import { CgminerClient } from "./cgminer";
import { loadConfig } from "./config";

// ── Helpers ───────────────────────────────────────────────────────────────────
let passed = 0;
let failed = 0;

function assert(label: string, condition: boolean, detail?: string) {
  if (condition) {
    console.log(`  ✅ PASS: ${label}`);
    passed++;
  } else {
    console.log(`  ❌ FAIL: ${label}${detail ? ` — ${detail}` : ""}`);
    failed++;
  }
}

function section(title: string) {
  console.log(`\n── ${title} ${"─".repeat(50 - title.length)}`);
}

// ── Embedded mock server ────────────────────
function startMockServer(port: number): Promise<net.Server> {
  return new Promise((resolve, reject) => {
    const server = net.createServer((socket) => {
      socket.on("data", (data) => {
        try {
          const { command } = JSON.parse(data.toString().trim());
          if (command === "summary") {
            socket.write(
              JSON.stringify({
                STATUS: [
                  {
                    STATUS: "S",
                    When: Math.floor(Date.now() / 1000),
                    Code: 11,
                    Msg: "Summary",
                    Description: "cgminer 4.11.1",
                  },
                ],
                SUMMARY: [
                  {
                    Elapsed: 120,
                    "MHS av": 550000,
                    "MHS 5s": 551500,
                    Accepted: 42,
                    Rejected: 1,
                    Hardware_Errors: 0,
                    Utility: 21.0,
                    Discarded: 0,
                    Stale: 0,
                  },
                ],
                id: 1,
              }),
            );
            socket.end();
          }
        } catch {
          socket.end();
        }
      });
    });

    server.on("error", reject);
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

function stopServer(server: net.Server): Promise<void> {
  return new Promise((resolve) => server.close(() => resolve()));
}

// ── Tests ─────────────────────────────────────────────────────────────────────
async function testConfig() {
  section("Config loading");
  try {
    const config = loadConfig("agent_config.json");
    assert("Config loads without throwing", true);
    assert(
      "machine_id is present",
      typeof config.machine_id === "string" && config.machine_id.length > 0,
    );
    assert(
      "operator_wallet is present",
      typeof config.operator_wallet === "string" &&
        config.operator_wallet.length > 0,
    );
    assert("miner.type is cgminer", config.miner.type === "cgminer");
    assert(
      "heartbeat_interval_sec is a number",
      typeof (config.heartbeat_interval_sec ?? 30) === "number",
    );
  } catch (err: any) {
    assert("Config loads without throwing", false, err.message);
  }
}

async function testMetricsFetch(port: number) {
  section("CGMiner metrics fetch (against mock)");
  const client = new CgminerClient("127.0.0.1", port);

  try {
    const metrics = await client.fetchMetrics();

    assert("fetchMetrics resolves", true);
    assert(
      "hashrate_ths is a positive number",
      metrics.hashrate_ths > 0,
      `got ${metrics.hashrate_ths}`,
    );
    assert(
      "hashrate_hs is a positive number",
      metrics.hashrate_hs > 0,
      `got ${metrics.hashrate_hs}`,
    );
    assert(
      "accepted_shares is a non-negative int",
      Number.isInteger(metrics.accepted_shares) && metrics.accepted_shares >= 0,
    );
    assert(
      "rejected_shares is a non-negative int",
      Number.isInteger(metrics.rejected_shares) && metrics.rejected_shares >= 0,
    );
    assert(
      "uptime_sec is positive",
      metrics.uptime_sec > 0,
      `got ${metrics.uptime_sec}`,
    );
    assert(
      "last_share_ts is a recent timestamp",
      metrics.last_share_ts > Date.now() - 5000,
    );
    assert(
      "pool_status_code is 200 when hashing",
      metrics.pool_status_code === 200,
      `got ${metrics.pool_status_code}`,
    );
    assert(
      "raw response is present",
      metrics.raw !== null && typeof metrics.raw === "object",
    );

    const expectedThs = 551500 / 1_000_000;
    assert(
      "TH/s conversion is correct",
      Math.abs(metrics.hashrate_ths - expectedThs) < 0.001,
      `expected ~${expectedThs.toFixed(4)}, got ${metrics.hashrate_ths}`,
    );
  } catch (err: any) {
    assert("fetchMetrics resolves", false, err.message);
  }
}

async function testRetryOnFailure() {
  section("Reconnection / retry logic");

  // Point at a port with nothing listening — all retries should fail,
  // then throw a single aggregated error (graceful degradation check)
  const client = new CgminerClient("127.0.0.1", 19999);
  const start = Date.now();

  try {
    await client.fetchMetrics();
    assert(
      "Throws after all retries exhausted",
      false,
      "Expected an error but got metrics",
    );
  } catch (err: any) {
    const elapsed = Date.now() - start;
    assert("Throws after all retries exhausted", true);
    // 3 retries with 2s+4s backoff = at least 6s total
    assert(
      "Retries take at least 6s (backoff is working)",
      elapsed >= 6000,
      `elapsed: ${elapsed}ms`,
    );
    assert(
      "Error message mentions retry count",
      err.message.includes("3 attempts"),
      err.message,
    );
  }
}

async function testNullByteStripping(port: number) {
  section("Null byte stripping (real CGMiner compatibility)");

  // Spin up a mock that appends \0 like a real CGMiner does
  const nullBytePort = port + 1;
  const server = await new Promise<net.Server>((resolve, reject) => {
    const s = net.createServer((socket) => {
      socket.on("data", () => {
        const json = JSON.stringify({
          STATUS: [
            {
              STATUS: "S",
              When: 0,
              Code: 11,
              Msg: "Summary",
              Description: "cgminer 4.11.1",
            },
          ],
          SUMMARY: [
            {
              Elapsed: 60,
              "MHS av": 100000,
              "MHS 5s": 100000,
              Accepted: 10,
              Rejected: 0,
              Hardware_Errors: 0,
              Utility: 10.0,
              Discarded: 0,
              Stale: 0,
            },
          ],
          id: 1,
        });
        socket.write(json + "\0"); // null byte appended like real CGMiner
        socket.end();
      });
    });
    s.on("error", reject);
    s.listen(nullBytePort, "127.0.0.1", () => resolve(s));
  });

  try {
    const client = new CgminerClient("127.0.0.1", nullBytePort);
    const metrics = await client.fetchMetrics();
    assert("Parses response with trailing null byte", metrics.hashrate_ths > 0);
  } catch (err: any) {
    assert("Parses response with trailing null byte", false, err.message);
  } finally {
    await stopServer(server);
  }
}

// ── Runner ────────────────────────────────────────────────────────────────────
async function run() {
  console.log("╔══════════════════════════════════════════════════════╗");
  console.log("║         RigAgent Phase 2 — Test Suite                ║");
  console.log("╚══════════════════════════════════════════════════════╝");

  const MOCK_PORT = 14028;
  const server = await startMockServer(MOCK_PORT);

  await testConfig();
  await testMetricsFetch(MOCK_PORT);
  await testNullByteStripping(MOCK_PORT);
  await testRetryOnFailure(); // run last — it takes ~6s due to backoff

  await stopServer(server);

  console.log(`\n${"═".repeat(54)}`);
  console.log(`  Results: ${passed} passed, ${failed} failed`);
  console.log(`${"═".repeat(54)}\n`);

  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error("Test runner crashed:", err.message);
  process.exit(1);
});
