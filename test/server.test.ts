import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createServer } from "../src/server.js";
import { buildFlightLog } from "./fixtures.js";

let dir: string, client: Client;
beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "adp-srv-"));
  fs.writeFileSync(path.join(dir, "bad.bin"), buildFlightLog({ vibe: 75, clipPerSec: 20 }));
  fs.writeFileSync(path.join(dir, "good.bin"), buildFlightLog());
  const [ct, st] = InMemoryTransport.createLinkedPair();
  await createServer().connect(st);
  client = new Client({ name: "test", version: "1" });
  await client.connect(ct);
});
afterAll(() => fs.rmSync(dir, { recursive: true, force: true }));

const text = (r: unknown) => ((r as { content: { text: string }[] }).content[0] as { text: string }).text;

describe("MCP server", () => {
  it("lists the six read-only tools", async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["check_attitude_tracking", "check_ekf", "check_motors_battery", "check_vibration", "get_parameters", "summarize_log"],
    );
    expect(tools.every((t) => t.annotations?.readOnlyHint === true)).toBe(true);
  });

  it("check_vibration flags a bad log", async () => {
    const r = await client.callTool({ name: "check_vibration", arguments: { path: path.join(dir, "bad.bin") } });
    expect(r.isError).toBeFalsy();
    expect(JSON.parse(text(r)).status).toBe("fail");
  });

  it("summarize_log works on a good log", async () => {
    const r = await client.callTool({ name: "summarize_log", arguments: { path: path.join(dir, "good.bin") } });
    expect(JSON.parse(text(r)).vehicle_guess).toBe("ArduCopter");
  });

  it("returns isError for bad paths instead of crashing", async () => {
    const r = await client.callTool({ name: "check_ekf", arguments: { path: path.join(dir, "missing.bin") } });
    expect(r.isError).toBe(true);
    expect(text(r)).toMatch(/not found/);
    const r2 = await client.callTool({ name: "check_ekf", arguments: { path: "/etc/passwd" } });
    expect(r2.isError).toBe(true);
  });

  it("rejects invalid arguments", async () => {
    const r = await client.callTool({ name: "check_ekf", arguments: {} }).catch((e) => ({ isError: true, e }));
    expect((r as { isError?: boolean }).isError).toBe(true);
  });
});
