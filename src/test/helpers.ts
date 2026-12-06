import { execFileSync, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export function tmpProject(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hyperaudio-test-"));
  fs.mkdirSync(path.join(dir, "assets"), { recursive: true });
  return dir;
}

/** Generate a sine wav fixture with ffmpeg. */
export function makeSine(file: string, freq: number, seconds: number, volume = 0.3): string {
  execFileSync("ffmpeg", [
    "-y", "-loglevel", "error",
    "-f", "lavfi", "-i", `sine=f=${freq}:d=${seconds}`,
    "-af", `volume=${volume}`,
    file,
  ]);
  return file;
}

export function writeMix(dir: string, mix: unknown, config: Record<string, unknown> = {}): void {
  fs.writeFileSync(path.join(dir, "mix.json"), JSON.stringify(mix, null, 2));
  fs.writeFileSync(
    path.join(dir, "hyperaudio.json"),
    JSON.stringify({ name: "test", entry: "mix.json", ...config })
  );
}

const NO_MASTER = { loudnorm: { enabled: false }, limiter: { enabled: false } };
export { NO_MASTER };

/** Mean volume (dB) over [ss, ss+t) of a file, optionally a single channel (0=L, 1=R). */
export function meanVolumeDb(file: string, ss = 0, t?: number, channel?: 0 | 1, pre?: string): number {
  const args = ["-hide_banner", "-nostats", "-ss", String(ss)];
  if (t) args.push("-t", String(t));
  args.push("-i", file);
  const chain = [pre, channel !== undefined ? `pan=mono|c0=c${channel}` : undefined, "volumedetect"].filter(Boolean);
  args.push("-af", chain.join(","));
  args.push("-f", "null", "-");
  const res = require_spawnSync("ffmpeg", args);
  const m = res.match(/mean_volume:\s*(-?[\d.]+|-inf) dB/);
  return m ? Number(m[1]) : -Infinity;
}

export function maxVolumeDb(file: string): number {
  const res = require_spawnSync("ffmpeg", ["-hide_banner", "-nostats", "-i", file, "-af", "volumedetect", "-f", "null", "-"]);
  const m = res.match(/max_volume:\s*(-?[\d.]+|-inf) dB/);
  return m ? Number(m[1]) : -Infinity;
}

/** Estimate dominant frequency (Hz) of a mono-ised file by counting zero crossings. */
export function estimateFreq(file: string): number {
  const buf = execFileSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-ac", "1", "-ar", "16000", "-f", "f32le", "pipe:1"],
    { maxBuffer: 64 * 1024 * 1024 }
  );
  let crossings = 0;
  let prev = buf.readFloatLE(0);
  const n = buf.length / 4;
  for (let i = 1; i < n; i++) {
    const v = buf.readFloatLE(i * 4);
    if ((prev < 0 && v >= 0) || (prev >= 0 && v < 0)) crossings++;
    prev = v;
  }
  return crossings / 2 / (n / 16000);
}

function require_spawnSync(cmd: string, args: string[]): string {
  const r = spawnSync(cmd, args, { encoding: "utf-8", maxBuffer: 64 * 1024 * 1024 });
  return r.stderr;
}
