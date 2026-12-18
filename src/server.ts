import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { loadLog } from "./logs.js";
import {
  checkAttitude, checkEkf, checkMotorsBattery, checkVibration, getParameters, summarize,
} from "./analysis.js";

export const SERVER_VERSION = "0.1.0";

const pathArg = z
  .string()
  .min(1)
  .describe("Path to an ArduPilot DataFlash .bin log on this machine (ArduCopter/Plane/Rover/Sub).");

const READ_ONLY = { readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false } as const;

type ToolResult = { content: { type: "text"; text: string }[]; isError?: boolean };

function ok(data: unknown): ToolResult {
  return { content: [{ type: "text", text: JSON.stringify(data, null, 2) }] };
}
function fail(e: unknown): ToolResult {
  const msg = e instanceof Error ? e.message : String(e);
  return { content: [{ type: "text", text: `Error: ${msg}` }], isError: true };
}
function run(fn: () => unknown): ToolResult {
  try {
    return ok(fn());
  } catch (e) {
    return fail(e);
  }
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "ardupilot-log-mcp", version: SERVER_VERSION });

  server.registerTool(
    "summarize_log",
    {
      title: "Summarize flight log",
      description:
        "Overview of an ArduPilot .bin log: duration, vehicle guess, flight modes, GPS quality, error messages and parse quality. Start here.",
      inputSchema: { path: pathArg },
      annotations: READ_ONLY,
    },
    ({ path }) => run(() => { const { file, log } = loadLog(path); return summarize(log, file); }),
  );

  server.registerTool(
    "check_vibration",
    {
      title: "Check vibration and clipping",
      description: "Checks VIBE messages against ArduPilot's 30/60 m/s/s guidance and counts accelerometer clipping per IMU.",
      inputSchema: { path: pathArg },
      annotations: READ_ONLY,
    },
    ({ path }) => run(() => checkVibration(loadLog(path).log)),
  );

  server.registerTool(
    "check_ekf",
    {
      title: "Check EKF health",
      description: "Checks EKF innovation test ratios (velocity, position, height, compass), lane switches and error messages.",
      inputSchema: { path: pathArg },
      annotations: READ_ONLY,
    },
    ({ path }) => run(() => checkEkf(loadLog(path).log)),
  );

  server.registerTool(
    "check_motors_battery",
    {
      title: "Check motors and battery",
      description: "Checks motor output balance and saturation (RCOU) and battery voltage sag (BAT).",
      inputSchema: {
        path: pathArg,
        motors: z.number().int().min(1).max(16).optional().describe("Number of motors, if auto-detection is wrong."),
      },
      annotations: READ_ONLY,
    },
    ({ path, motors }) => run(() => checkMotorsBattery(loadLog(path).log, motors !== undefined ? { motors } : {})),
  );

  server.registerTool(
    "check_attitude_tracking",
    {
      title: "Check attitude tracking",
      description: "Compares actual and desired roll/pitch/yaw (ATT) to flag poor tracking that may point to PID or filter problems.",
      inputSchema: { path: pathArg },
      annotations: READ_ONLY,
    },
    ({ path }) => run(() => checkAttitude(loadLog(path).log)),
  );

  server.registerTool(
    "get_parameters",
    {
      title: "Get logged parameters",
      description: "Returns parameter values recorded in the log, by exact names or by prefix (for example INS_HNTCH).",
      inputSchema: {
        path: pathArg,
        names: z.array(z.string().min(1).max(32)).max(100).optional().describe("Exact parameter names."),
        prefix: z.string().min(1).max(32).optional().describe("Parameter name prefix."),
      },
      annotations: READ_ONLY,
    },
    ({ path, names, prefix }) => run(() => getParameters(loadLog(path).log, { names, prefix })),
  );

  return server;
}
