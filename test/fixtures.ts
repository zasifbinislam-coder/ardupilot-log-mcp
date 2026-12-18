import { LogWriter } from "./logwriter.js";

export interface FlightOpts {
  seconds?: number;
  vibe?: number;          // mean vibration m/s/s
  clipPerSec?: number;
  ekfBadFraction?: number; // fraction of XKF4 samples with SV > 1
  motorOffset?: number;   // PWM added to motor 1
  satFraction?: number;   // fraction of samples with a motor at 2000
  sagPct?: number;        // battery sag percent
  attErrDeg?: number;     // roll/pitch error amplitude
  msgs?: string[];
  params?: Record<string, number>;
}

function prng(seed: number) {
  let s = seed >>> 0;
  return () => { s = (Math.imul(s, 1664525) + 1013904223) >>> 0; return s / 4294967296; };
}

export function buildFlightLog(o: FlightOpts = {}): Uint8Array {
  const { seconds = 60, vibe = 10, clipPerSec = 0, ekfBadFraction = 0, motorOffset = 0, satFraction = 0, sagPct = 8, attErrDeg = 0.5 } = o;
  const rnd = prng(42);
  const w = new LogWriter();
  w.define({ id: 129, name: "MSG", format: "QZ", columns: "TimeUS,Message" });
  w.define({ id: 130, name: "VIBE", format: "QBfffI", columns: "TimeUS,IMU,VibeX,VibeY,VibeZ,Clip" });
  w.define({ id: 131, name: "ATT", format: "QcccccCC", columns: "TimeUS,DesRoll,Roll,DesPitch,Pitch,DesYaw,Yaw,ErrRP" });
  w.define({ id: 132, name: "RCOU", format: "QHHHH", columns: "TimeUS,C1,C2,C3,C4" });
  w.define({ id: 133, name: "BAT", format: "QBfffff", columns: "TimeUS,Inst,Volt,VoltR,Curr,CurrTot,EnrgTot" });
  w.define({ id: 134, name: "XKF4", format: "QBcccc", columns: "TimeUS,C,SV,SP,SH,SM" });
  w.define({ id: 135, name: "PARM", format: "QNff", columns: "TimeUS,Name,Value,Default" });
  w.define({ id: 136, name: "MODE", format: "QMBB", columns: "TimeUS,Mode,ModeNum,Rsn" });
  w.define({ id: 137, name: "ERR", format: "QBB", columns: "TimeUS,Subsys,ECode" });
  w.define({ id: 138, name: "GPS", format: "QBBBcLLe", columns: "TimeUS,I,Status,NSats,HDop,Lat,Lng,Alt" });

  w.write("MSG", [0, "ArduCopter V4.5.0 (synthetic)"]);
  for (const m of o.msgs ?? []) w.write("MSG", [1_000_000, m]);
  for (const [k, v] of Object.entries(o.params ?? { INS_HNTCH_ENABLE: 1 })) w.write("PARM", [0, k, v, 0]);
  w.write("MODE", [0, 5, 5, 0]);

  const hz = 10;
  let clip = 0;
  for (let i = 0; i < seconds * hz; i++) {
    const t = Math.round((i / hz) * 1e6) + 1_000_000;
    clip += Math.round(clipPerSec / hz);
    const n = () => (rnd() - 0.5) * 2;
    w.write("VIBE", [t, 0, Math.max(0, vibe + n() * 2), Math.max(0, vibe + n() * 2), Math.max(0, vibe * 1.2 + n() * 2), clip]);
    const e = attErrDeg * Math.sin(i / 3) + n() * 0.1;
    w.write("ATT", [t, 0, e, 0, -e, 0, 0, 0]);
    const sat = rnd() < satFraction;
    w.write("RCOU", [t, 1500 + motorOffset + (sat ? 600 : 0) + Math.round(n() * 10), 1500 + Math.round(n() * 10), 1500 + Math.round(n() * 10), 1500 + Math.round(n() * 10)]);
    const volt = 16.0 * (1 - (sagPct / 100) * (i / (seconds * hz)));
    w.write("BAT", [t, 0, volt, volt, 12, i * 0.3, 0]);
    w.write("XKF4", [t, 0, rnd() < ekfBadFraction ? 1.8 : 0.2, 0.2, 0.2, 0.2]);
    if (i % 10 === 0) w.write("GPS", [t, 0, 3, 14, 0.9, 0, 0, 100]);
  }
  return w.build();
}
