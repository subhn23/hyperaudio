import { execFile } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { renderProject } from "./renderer.js";

const execFileAsync = promisify(execFile);

export interface SpectrogramOptions {
  /** Audio file, or a project directory (the mix is rendered first) */
  target: string;
  outPath: string;
  width?: number;
  height?: number;
  /** "intensity" | "channel" | "rainbow" | "fire" ... (ffmpeg showspectrumpic color mode) */
  color?: string;
  /** Linear or log amplitude scale */
  scale?: "lin" | "log" | "sqrt" | "cbrt";
  /** Limit to a track in project mode */
  trackId?: string;
  /** Draw frequency/time legend */
  legend?: boolean;
}

export async function renderSpectrogram(opts: SpectrogramOptions): Promise<string> {
  const target = path.resolve(opts.target);
  if (!fs.existsSync(target)) throw new Error(`Not found: ${target}`);
  const out = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });

  let input = target;
  let tmpDir: string | undefined;
  try {
    if (fs.statSync(target).isDirectory()) {
      tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hyperaudio-spec-"));
      input = path.join(tmpDir, "mix.wav");
      await renderProject({
        projectDir: target,
        outPath: input,
        bitDepth: 32,
        ...(opts.trackId ? { stemOf: opts.trackId, skipMaster: true } : {}),
      });
    }
    const w = opts.width ?? 1400;
    const h = opts.height ?? 480;
    const filter = `showspectrumpic=s=${w}x${h}:legend=${opts.legend === false ? 0 : 1}:color=${opts.color ?? "intensity"}:scale=${opts.scale ?? "log"}`;
    await execFileAsync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", input, "-lavfi", filter, "-frames:v", "1", out], {
      maxBuffer: 20 * 1024 * 1024,
    });
    return out;
  } finally {
    if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}
