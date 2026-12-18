/**
 * Minimal parser for the ArduPilot DataFlash binary log format (.bin).
 *
 * Each message is: 0xA3 0x95 <msgId> <payload...>
 * The layout of every message is described by an FMT message (id 128) that appears
 * near the start of the log, so we read formats from the log instead of hard-coding them.
 */

export type FieldValue = number | string | number[];
export type Row = Record<string, FieldValue>;

export interface FormatDef {
  type: number;
  length: number; // total message length including the 3-byte header
  name: string;
  format: string;
  labels: string[];
  /** True when the declared format does not add up to `length`; such messages are skipped. */
  unsupported: boolean;
}

export interface ParsedLog {
  formats: Map<string, FormatDef>;
  rows: Map<string, Row[]>;
  counts: Map<string, number>;
  firstTimeUS: number | undefined;
  lastTimeUS: number | undefined;
  bytes: number;
  skippedBytes: number;
  unknownIds: number;
  truncated: boolean;
  rowsDropped: number;
}

export interface ParseOptions {
  /** Only decode these message names (everything is still counted). Undefined = decode all. */
  include?: Set<string>;
  /** Safety cap on stored rows per message name. */
  maxRowsPerMessage?: number;
}

const HEAD1 = 0xa3;
const HEAD2 = 0x95;
const FMT_ID = 128;
const HEADER = 3;

/** Payload size in bytes for each DataFlash format character. */
const SIZES: Record<string, number> = {
  b: 1, B: 1, h: 2, H: 2, i: 4, I: 4, f: 4, d: 8,
  n: 4, N: 16, Z: 64,
  c: 2, C: 2, e: 4, E: 4, L: 4, M: 1, q: 8, Q: 8, a: 64,
};

export function formatSize(format: string): number | null {
  let total = 0;
  for (const ch of format) {
    const s = SIZES[ch];
    if (s === undefined) return null;
    total += s;
  }
  return total;
}

function readString(buf: Uint8Array, start: number, len: number): string {
  let end = start;
  const max = start + len;
  while (end < max && buf[end] !== 0) end++;
  let out = "";
  for (let i = start; i < end; i++) out += String.fromCharCode(buf[i] as number);
  return out;
}

export function decodeRow(dv: DataView, buf: Uint8Array, offset: number, def: FormatDef): Row {
  const row: Row = {};
  let o = offset + HEADER;
  for (let i = 0; i < def.format.length; i++) {
    const ch = def.format[i] as string;
    const label = def.labels[i] ?? `f${i}`;
    let v: FieldValue;
    switch (ch) {
      case "b": v = dv.getInt8(o); break;
      case "B": v = dv.getUint8(o); break;
      case "M": v = dv.getUint8(o); break;
      case "h": v = dv.getInt16(o, true); break;
      case "H": v = dv.getUint16(o, true); break;
      case "i": v = dv.getInt32(o, true); break;
      case "I": v = dv.getUint32(o, true); break;
      case "f": v = dv.getFloat32(o, true); break;
      case "d": v = dv.getFloat64(o, true); break;
      case "c": v = dv.getInt16(o, true) * 0.01; break;
      case "C": v = dv.getUint16(o, true) * 0.01; break;
      case "e": v = dv.getInt32(o, true) * 0.01; break;
      case "E": v = dv.getUint32(o, true) * 0.01; break;
      case "L": v = dv.getInt32(o, true) * 1e-7; break; // degrees
      case "q": v = Number(dv.getBigInt64(o, true)); break;
      case "Q": v = Number(dv.getBigUint64(o, true)); break;
      case "n": v = readString(buf, o, 4); break;
      case "N": v = readString(buf, o, 16); break;
      case "Z": v = readString(buf, o, 64); break;
      case "a": {
        const arr: number[] = [];
        for (let k = 0; k < 32; k++) arr.push(dv.getInt16(o + k * 2, true));
        v = arr;
        break;
      }
      default: v = 0;
    }
    row[label] = v;
    o += SIZES[ch] as number;
  }
  return row;
}

function makeFormat(type: number, length: number, name: string, format: string, columns: string): FormatDef {
  const size = formatSize(format);
  return {
    type,
    length,
    name,
    format,
    labels: columns.split(",").map((s) => s.trim()),
    unsupported: size === null || size + HEADER !== length,
  };
}

export function parseDataflash(input: Uint8Array, opts: ParseOptions = {}): ParsedLog {
  const maxRows = opts.maxRowsPerMessage ?? 500_000;
  const dv = new DataView(input.buffer, input.byteOffset, input.byteLength);
  const byId = new Map<number, FormatDef>();
  const result: ParsedLog = {
    formats: new Map(),
    rows: new Map(),
    counts: new Map(),
    firstTimeUS: undefined,
    lastTimeUS: undefined,
    bytes: input.byteLength,
    skippedBytes: 0,
    unknownIds: 0,
    truncated: false,
    rowsDropped: 0,
  };

  const fmtDef = makeFormat(FMT_ID, 89, "FMT", "BBnNZ", "Type,Length,Name,Format,Columns");
  byId.set(FMT_ID, fmtDef);
  result.formats.set("FMT", fmtDef);

  const len = input.byteLength;
  let pos = 0;
  while (pos + HEADER <= len) {
    if (input[pos] !== HEAD1 || input[pos + 1] !== HEAD2) {
      pos++;
      result.skippedBytes++;
      continue;
    }
    const id = input[pos + 2] as number;
    const def = byId.get(id);
    if (!def) {
      pos++;
      result.skippedBytes++;
      result.unknownIds++;
      continue;
    }
    if (pos + def.length > len) {
      result.truncated = true;
      break;
    }

    result.counts.set(def.name, (result.counts.get(def.name) ?? 0) + 1);

    if (!def.unsupported) {
      if (id === FMT_ID) {
        const row = decodeRow(dv, input, pos, def);
        const nf = makeFormat(
          row.Type as number,
          row.Length as number,
          row.Name as string,
          row.Format as string,
          row.Columns as string,
        );
        if (nf.length >= HEADER) {
          byId.set(nf.type, nf);
          result.formats.set(nf.name, nf);
        }
        if (opts.include?.has("FMT")) store(result, "FMT", row, maxRows);
      } else {
        // Cheap duration tracking: most messages start with TimeUS (uint64).
        if (def.format[0] === "Q" && def.labels[0] === "TimeUS") {
          const t = Number(dv.getBigUint64(pos + HEADER, true));
          if (result.firstTimeUS === undefined || t < result.firstTimeUS) result.firstTimeUS = t;
          if (result.lastTimeUS === undefined || t > result.lastTimeUS) result.lastTimeUS = t;
        }
        if (!opts.include || opts.include.has(def.name)) {
          store(result, def.name, decodeRow(dv, input, pos, def), maxRows);
        }
      }
    }
    pos += def.length;
  }
  return result;
}

function store(result: ParsedLog, name: string, row: Row, maxRows: number): void {
  let list = result.rows.get(name);
  if (!list) {
    list = [];
    result.rows.set(name, list);
  }
  if (list.length >= maxRows) {
    result.rowsDropped++;
    return;
  }
  list.push(row);
}
