# ardupilot-log-mcp

An [MCP](https://modelcontextprotocol.io) server that lets an AI assistant (Claude Desktop, Claude Code, any MCP client) read **ArduPilot DataFlash `.bin` logs** and run first-pass health checks: vibration, EKF, motors/battery and attitude tracking.

It is **read-only**, runs locally over stdio, and never sends your logs anywhere. The AI only sees the summarized results the tools return.

## Tools

| Tool | What it does |
|---|---|
| `summarize_log` | Duration, vehicle guess, flight modes, GPS quality, error messages, parse quality. Start here. |
| `check_vibration` | VIBE vs ArduPilot's 30 / 60 m/s/s guidance, accelerometer clipping per IMU. |
| `check_ekf` | XKF4/NKF4 test ratios (velocity, position, height, compass), lane switches, ERR codes. |
| `check_motors_battery` | Motor balance and saturation (RCOU), battery voltage sag (BAT). Optional `motors` argument. |
| `check_attitude_tracking` | Desired vs actual roll/pitch (ATT) RMS error. |
| `get_parameters` | Parameter values stored in the log, by `names` or `prefix`. |

Each check returns `status` (`ok`, `warn`, `fail`, `no_data`), plain-language `findings` with advice, raw `metrics`, and `notes`.

## Install

```bash
git clone <this repo>
cd ardupilot-log-mcp
npm install
npm run build
```

Requires Node 20+ (developed on Node 24).

### Claude Desktop

Add to `claude_desktop_config.json`:

```json
{
  "mcpServers": {
    "ardupilot-logs": {
      "command": "node",
      "args": ["/absolute/path/to/ardupilot-log-mcp/dist/index.js"],
      "env": { "ARDUPILOT_LOG_DIR": "/absolute/path/to/your/logs" }
    }
  }
}
```

### Claude Code

```bash
claude mcp add ardupilot-logs -e ARDUPILOT_LOG_DIR=/path/to/your/logs -- node /absolute/path/to/ardupilot-log-mcp/dist/index.js
```

Then ask: *"Summarize /path/to/your/logs/00000012.BIN and tell me if the vibration or EKF looks bad."*

## Try it without a real log

```bash
npm run make-sample      # writes synthetic logs to samples/
```

`samples/` has a good hover log and logs with bad vibration, a bad EKF, bad motors/battery, and a log whose text contains a prompt-injection attempt.

## Security

- **Read-only.** No tool writes, deletes, or executes anything. All tools are annotated `readOnlyHint`.
- **Path checks.** Only existing regular files ending in `.bin`; NUL bytes rejected; symlinks resolved. Set `ARDUPILOT_LOG_DIR` to restrict reads to one folder (strongly recommended). `ARDUPILOT_LOG_MAX_MB` caps file size (default 200).
- **Untrusted log text.** Logs contain free text (MSG messages) that could be crafted to manipulate an AI. Text from the log is stripped of control characters, capped at 160 characters, and returned only under `untrusted_log_text` with a note saying to treat it as data.
- **Robust parser.** Corrupt, truncated or random input is skipped or resynced, not thrown on. Row counts are capped per message type.
- No network access, no telemetry.

## Honest limitations

- **Automated tests use synthetic logs** (see `test/fixtures.ts`), plus unit tests for the parser and path rules. I have also run the server on logs from my own drones, but it has not been systematically validated against a large set of real flight logs. Please try it on your own logs and open an issue if a result looks wrong.
- Vibration limits (30 / 60 m/s/s) come from the ArduPilot documentation. Other thresholds (motor imbalance, saturation, battery sag, attitude RMS) are **rules of thumb**, not official limits, and can misfire on unusual airframes.
- Only the message types listed above are analyzed. ERR subsystem/error codes are returned raw, not decoded.
- Message and mode names are best-effort and tuned for ArduCopter. Plane/Rover/Sub logs parse, but some checks may say `no_data`.
- Not a tuning tool or a safety certification. It is a first screen to point you at what to look at in Mission Planner or MAVExplorer.

## Development

```bash
npm run typecheck
npm test
npm run build
```

Layout: `src/dataflash.ts` (binary parser), `src/logs.ts` (path safety + cache), `src/analysis.ts` (checks), `src/server.ts` (MCP tools), `test/` (synthetic log writer and tests).

## License

MIT
