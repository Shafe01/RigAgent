import net from "net";

const PORT = 4028;

// matching what a real ASIC would report over time
const state = {
  startTime: Math.floor(Date.now() / 1000),
  accepted: 0,
  rejected: 0,
  hardwareErrors: 0,
  baseHashrate: 550_000, // (~550 GH/s)
};

function generateFakeSummary() {
  const now = Math.floor(Date.now() / 1000);
  const elapsed = now - state.startTime;

  state.accepted += Math.floor(Math.random() * 5);
  state.rejected += Math.random() < 0.05 ? 1 : 0;
  state.hardwareErrors += Math.random() < 0.02 ? 1 : 0;

  const fluctuation = Math.floor(Math.random() * 5_500 - 2_750);
  const mhs5s = state.baseHashrate + fluctuation;

  return {
    STATUS: [
      {
        STATUS: "S",
        When: now,
        Code: 11,
        Msg: "Summary",
        Description: "cgminer 4.11.1",
      },
    ],
    SUMMARY: [
      {
        Elapsed: elapsed,
        "MHS av": state.baseHashrate,
        "MHS 5s": mhs5s,
        Found_Blocks: 0,
        Getworks: 0,
        Accepted: state.accepted,
        Rejected: state.rejected,
        Hardware_Errors: state.hardwareErrors,
        Utility: Number(
          (state.accepted / Math.max(elapsed / 60, 1)).toFixed(2),
        ),
        Discarded: 0,
        Stale: 0,
      },
    ],
    id: 1,
  };
}

const server = net.createServer((socket) => {
  console.log(`[${new Date().toISOString()}] Agent connected`);

  socket.on("data", (data) => {
    const message = data.toString().trim();

    try {
      const parsed = JSON.parse(message);

      if (parsed.command === "summary") {
        const response = JSON.stringify(generateFakeSummary());
        socket.write(response);
        socket.end();
      } else {
        socket.write(JSON.stringify({ error: "Unknown command" }));
        socket.end();
      }
    } catch {
      socket.write(JSON.stringify({ error: "Invalid JSON" }));
      socket.end();
    }
  });

  socket.on("end", () =>
    console.log(`[${new Date().toISOString()}] Agent disconnected`),
  );
  socket.on("error", (err) => console.error("Socket error:", err.message));
});

server.on("error", (err) => {
  console.error("Server error:", err.message);
  process.exit(1);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Mock CGMiner API listening on 127.0.0.1:${PORT}`);
  console.log(`Base hashrate: ${(state.baseHashrate / 1000).toFixed(0)} GH/s`);
  console.log("Waiting for agent connections...\n");
});
