## Requirements

- Node.js 20+
- npm
- PM2 (for daemonization)

---

## Project Structure

```
RigAgent/
├── src/
│   ├── agent.ts          # Main daemon — heartbeat loop
│   ├── cgminer.ts        # TCP client with retry + backoff
│   ├── config.ts         # Config loader
│   ├── mockCgminer.ts    # Dev tool — simulates CGMiner API (never deployed)
│   └── test.ts           # Test suite
├── agent_config.json     # Agent configuration
├── ecosystem.config.js   # PM2 daemon config
├── package.json
└── tsconfig.json
```

---

## Setup

**Install dependencies**

```bash
npm install
```

---

## Running

### Development (with mock CGMiner)

Run these in two separate terminals:

```bash
# Terminal 1 — start the mock CGMiner API
npm run mock

# Terminal 2 — start the agent
npm run dev
```

### Production (compiled + PM2)

```bash
npm run build
npm install -g pm2
pm2 start ecosystem.config.js
pm2 logs rig-agent
```

### Persist across reboots (Linux only)

```bash
pm2 startup    # run the command it outputs
pm2 save
```

---

## Testing

```bash
npm test
```

Runs 19 tests covering config loading, metrics fetch, unit conversions, null byte compatibility, and retry/backoff logic. No external dependencies needed — the test suite spins up its own mock servers internally.

---

## PM2 Commands

```bash
pm2 list                  # check status
pm2 logs rig-agent        # live logs
pm2 stop rig-agent        # stop
pm2 restart rig-agent     # restart
pm2 delete rig-agent      # remove from PM2
```

---

## Logs

Runtime logs are written to `logs/agent.log` in addition to the console. The `logs/` directory is created automatically on first run.

---
