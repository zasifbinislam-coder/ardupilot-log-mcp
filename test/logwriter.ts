/** Builds synthetic ArduPilot DataFlash logs for tests. */
export interface MsgDef { id: number; name: string; format: string; columns: string; }

const SIZES: Record<string, number> = { b: 1, B: 1, h: 2, H: 2, i: 4, I: 4, f: 4, d: 8, n: 4, N: 16, Z: 64, c: 2, C: 2, e: 4, E: 4, L: 4, M: 1, q: 8, Q: 8 };
export const sizeOf = (fmt: string) => 3 + [...fmt].reduce((s, ch) => s + (SIZES[ch] ?? 0), 0);

function ascii(s: string, n: number): number[] {
  const out = new Array<number>(n).fill(0);
  for (let i = 0; i < Math.min(n, s.length); i++) out[i] = s.charCodeAt(i) & 0x7f;
  return out;
}

export class LogWriter {
  private chunks: number[] = [];
  private defs = new Map<string, MsgDef>();

  define(def: MsgDef): void {
    this.defs.set(def.name, def);
    const body = [def.id, sizeOf(def.format), ...ascii(def.name, 4), ...ascii(def.format, 16), ...ascii(def.columns, 64)];
    this.chunks.push(0xa3, 0x95, 128, ...body);
  }

  write(name: string, values: (number | string | number[])[]): void {
    const def = this.defs.get(name);
    if (!def) throw new Error(`undefined message ${name}`);
    const buf = new ArrayBuffer(sizeOf(def.format) - 3);
    const dv = new DataView(buf);
    let o = 0;
    [...def.format].forEach((ch, i) => {
      const v = values[i] as number | string | number[];
      const num = typeof v === "number" ? v : 0;
      switch (ch) {
        case "b": dv.setInt8(o, num); o += 1; break;
        case "B": case "M": dv.setUint8(o, num); o += 1; break;
        case "h": dv.setInt16(o, num, true); o += 2; break;
        case "H": dv.setUint16(o, num, true); o += 2; break;
        case "c": dv.setInt16(o, Math.round(num * 100), true); o += 2; break;
        case "C": dv.setUint16(o, Math.round(num * 100), true); o += 2; break;
        case "i": dv.setInt32(o, num, true); o += 4; break;
        case "I": dv.setUint32(o, num, true); o += 4; break;
        case "e": dv.setInt32(o, Math.round(num * 100), true); o += 4; break;
        case "E": dv.setUint32(o, Math.round(num * 100), true); o += 4; break;
        case "L": dv.setInt32(o, Math.round(num * 1e7), true); o += 4; break;
        case "f": dv.setFloat32(o, num, true); o += 4; break;
        case "d": dv.setFloat64(o, num, true); o += 8; break;
        case "q": dv.setBigInt64(o, BigInt(Math.round(num)), true); o += 8; break;
        case "Q": dv.setBigUint64(o, BigInt(Math.round(num)), true); o += 8; break;
        case "n": case "N": case "Z": {
          const len = ch === "n" ? 4 : ch === "N" ? 16 : 64;
          const bytes = ascii(String(v ?? ""), len);
          bytes.forEach((b, k) => dv.setUint8(o + k, b));
          o += len; break;
        }
      }
    });
    this.chunks.push(0xa3, 0x95, def.id, ...new Uint8Array(buf));
  }

  /** Raw bytes, for corruption tests. */
  raw(...bytes: number[]): void { this.chunks.push(...bytes); }

  build(): Uint8Array { return Uint8Array.from(this.chunks); }
}
