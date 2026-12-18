import fs from "node:fs";
import path from "node:path";
import { parseDataflash, type ParsedLog } from "./dataflash.js";

/** Messages the analyzers need. Everything else is only counted, which keeps memory low. */
export const WANTED = new Set(["MSG", "ERR", "MODE", "PARM", "VIBE", "XKF4", "NKF4", "ATT", "RCOU", "BAT", "GPS"]);

export interface LimitsEnv {
  ARDUPILOT_LOG_DIR?: string | undefined;
  ARDUPILOT_LOG_MAX_MB?: string | undefined;
}

/**
 * Validate a user-supplied path before reading it.
 * - must be an existing regular file with a .bin extension
 * - size capped (default 200 MB)
 * - if ARDUPILOT_LOG_DIR is set, the real path must be inside that directory (symlinks resolved)
 */
export function resolveLogPath(input: string, env: LimitsEnv = process.env): string {
  if (typeof input !== "string" || input.length === 0 || input.includes("\0")) {
    throw new Error("path must be a non-empty string");
  }
  const abs = path.resolve(input);
  if (path.extname(abs).toLowerCase() !== ".bin") {
    throw new Error("only ArduPilot DataFlash .bin logs are supported");
  }
  let real: string;
  try {
    real = fs.realpathSync(abs);
  } catch {
    throw new Error("file not found");
  }
  const st = fs.statSync(real);
  if (!st.isFile()) throw new Error("path is not a regular file");

  const maxMb = Number(env.ARDUPILOT_LOG_MAX_MB ?? 200);
  if (Number.isFinite(maxMb) && st.size > maxMb * 1024 * 1024) {
    throw new Error(`file is larger than the ${maxMb} MB limit (set ARDUPILOT_LOG_MAX_MB to change it)`);
  }

  if (env.ARDUPILOT_LOG_DIR) {
    const root = fs.realpathSync(path.resolve(env.ARDUPILOT_LOG_DIR));
    const rel = path.relative(root, real);
    if (rel.startsWith("..") || path.isAbsolute(rel)) {
      throw new Error("path is outside the allowed log directory (ARDUPILOT_LOG_DIR)");
    }
  }
  return real;
}

const cache = new Map<string, ParsedLog>();
const CACHE_MAX = 3;

export function loadLog(input: string, env: LimitsEnv = process.env): { file: string; log: ParsedLog } {
  const real = resolveLogPath(input, env);
  const st = fs.statSync(real);
  const key = `${real}|${st.mtimeMs}|${st.size}`;
  let log = cache.get(key);
  if (!log) {
    const buf = fs.readFileSync(real);
    log = parseDataflash(buf, { include: WANTED });
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(key, log);
  }
  return { file: path.basename(real), log };
}

export function clearCache(): void {
  cache.clear();
}
