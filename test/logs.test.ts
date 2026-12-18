import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { clearCache, loadLog, resolveLogPath } from "../src/logs.js";
import { buildFlightLog } from "./fixtures.js";

let dir: string, outside: string;
beforeAll(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "adp-in-"));
  outside = fs.mkdtempSync(path.join(os.tmpdir(), "adp-out-"));
  fs.writeFileSync(path.join(dir, "a.bin"), buildFlightLog({ seconds: 5 }));
  fs.writeFileSync(path.join(dir, "notes.txt"), "hi");
  fs.writeFileSync(path.join(outside, "b.bin"), buildFlightLog({ seconds: 5 }));
  fs.symlinkSync(path.join(outside, "b.bin"), path.join(dir, "link.bin"));
});
afterAll(() => { fs.rmSync(dir, { recursive: true, force: true }); fs.rmSync(outside, { recursive: true, force: true }); });

describe("resolveLogPath", () => {
  it("accepts a normal .bin", () => {
    expect(resolveLogPath(path.join(dir, "a.bin"), {})).toContain("a.bin");
  });
  it("rejects empty, NUL, wrong extension, missing, directory", () => {
    expect(() => resolveLogPath("", {})).toThrow();
    expect(() => resolveLogPath("a\0.bin", {})).toThrow();
    expect(() => resolveLogPath(path.join(dir, "notes.txt"), {})).toThrow(/\.bin/);
    expect(() => resolveLogPath(path.join(dir, "nope.bin"), {})).toThrow(/not found/);
    fs.mkdirSync(path.join(dir, "d.bin"), { recursive: true });
    expect(() => resolveLogPath(path.join(dir, "d.bin"), {})).toThrow(/regular file/);
  });
  it("enforces the size cap", () => {
    expect(() => resolveLogPath(path.join(dir, "a.bin"), { ARDUPILOT_LOG_MAX_MB: "0.0001" })).toThrow(/limit/);
  });
  it("enforces ARDUPILOT_LOG_DIR including symlinks and ..", () => {
    const env = { ARDUPILOT_LOG_DIR: dir };
    expect(() => resolveLogPath(path.join(dir, "a.bin"), env)).not.toThrow();
    expect(() => resolveLogPath(path.join(outside, "b.bin"), env)).toThrow(/outside/);
    expect(() => resolveLogPath(path.join(dir, "link.bin"), env)).toThrow(/outside/);
    expect(() => resolveLogPath(path.join(dir, "..", path.basename(outside), "b.bin"), env)).toThrow(/outside/);
  });
});

describe("loadLog cache", () => {
  it("returns the same parsed object until the file changes", () => {
    clearCache();
    const p = path.join(dir, "a.bin");
    const a = loadLog(p, {}), b = loadLog(p, {});
    expect(a.log).toBe(b.log);
    fs.writeFileSync(p, buildFlightLog({ seconds: 6 }));
    expect(loadLog(p, {}).log).not.toBe(a.log);
  });
});
