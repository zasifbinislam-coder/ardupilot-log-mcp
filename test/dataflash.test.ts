import { describe, expect, it } from "vitest";
import { parseDataflash } from "../src/dataflash.js";
import { LogWriter } from "./logwriter.js";

describe("parseDataflash", () => {
  it("decodes every supported format char", () => {
    const w = new LogWriter();
    // FMT format field is 16 chars max, so split across two messages
    w.define({ id: 140, name: "ALL", format: "bBhHiIfdnNZcCeEL", columns: "a,b,c,d,e,f,g,h,i,j,k,l,m,n,o,p" });
    w.define({ id: 144, name: "ALL2", format: "MqQ", columns: "q,r,s" });
    w.write("ALL", [-5, 200, -300, 60000, -70000, 4000000000, 1.5, 2.25, "ab", "name16", "zed", 1.23, 4.56, 7.89, 8.5, 12.5]);
    w.write("ALL2", [3, -123456, 654321]);
    const log = parseDataflash(w.build());
    const r = { ...log.rows.get("ALL")![0]!, ...log.rows.get("ALL2")![0]! };
    expect(r.a).toBe(-5); expect(r.b).toBe(200); expect(r.c).toBe(-300); expect(r.d).toBe(60000);
    expect(r.e).toBe(-70000); expect(r.f).toBe(4000000000);
    expect(r.g).toBeCloseTo(1.5); expect(r.h).toBeCloseTo(2.25);
    expect(r.i).toBe("ab"); expect(r.j).toBe("name16"); expect(r.k).toBe("zed");
    expect(r.l).toBeCloseTo(1.23); expect(r.m).toBeCloseTo(4.56); expect(r.n).toBeCloseTo(7.89);
    expect(r.o).toBeCloseTo(8.5); expect(r.p).toBeCloseTo(12.5, 4);
    expect(r.q).toBe(3); expect(Number(r.r)).toBe(-123456); expect(Number(r.s)).toBe(654321);
  });

  it("resyncs after garbage bytes", () => {
    const w = new LogWriter();
    w.define({ id: 141, name: "T", format: "QB", columns: "TimeUS,V" });
    w.write("T", [1, 1]);
    w.raw(0x00, 0x11, 0x22, 0xa3);
    w.write("T", [2, 2]);
    const log = parseDataflash(w.build());
    expect(log.rows.get("T")!.length).toBe(2);
    expect(log.skippedBytes).toBeGreaterThan(0);
  });

  it("handles truncation and unknown ids without throwing", () => {
    const w = new LogWriter();
    w.define({ id: 142, name: "T", format: "QB", columns: "TimeUS,V" });
    w.write("T", [1, 1]);
    w.raw(0xa3, 0x95, 200, 1, 2, 3); // unknown id
    w.raw(0xa3, 0x95, 142, 1, 2);    // truncated record
    const log = parseDataflash(w.build());
    expect(log.rows.get("T")!.length).toBe(1);
    expect(log.unknownIds).toBeGreaterThan(0);
  });

  it("returns an empty log for empty or random input", () => {
    expect(parseDataflash(new Uint8Array(0)).rows.size).toBe(0);
    const junk = Uint8Array.from({ length: 5000 }, (_, i) => (i * 31) & 0xff);
    expect(() => parseDataflash(junk)).not.toThrow();
  });

  it("respects maxRowsPerMessage", () => {
    const w = new LogWriter();
    w.define({ id: 143, name: "T", format: "QB", columns: "TimeUS,V" });
    for (let i = 0; i < 50; i++) w.write("T", [i, 1]);
    const log = parseDataflash(w.build(), { maxRowsPerMessage: 10 });
    expect(log.rows.get("T")!.length).toBe(10);
    expect(log.rowsDropped).toBe(40);
  });
});
