import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { buildFfmpegPlan } from "./dsp.js";
import { checkProject, loadMixConfig, probeAudioFile } from "./project.js";

const execFileAsync = promisify(execFile);

export type AudioOutputFormat = "wav" | "mp3" | "m4a" | "aac" | "flac" | "ogg";

export interface RenderOptions {
  projectDir: string;
  outPath: string;
  format?: AudioOutputFormat;
  bitrate?: string;
}

export interface SliceOptions {
  inputPath: string;
  outPath: string;
  inSec?: number;
  durationSec?: number;
  fadeInSec?: number;
  fadeOutSec?: number;
  gainDb?: number;
  sampleRate?: number;
}

function inferFormat(outPath: string): AudioOutputFormat {
  const ext = path.extname(outPath).toLowerCase().replace(".", "");
  if (ext === "mp3") return "mp3";
  if (ext === "m4a") return "m4a";
  if (ext === "aac") return "aac";
  if (ext === "flac") return "flac";
  if (ext === "ogg") return "ogg";
  return "wav";
}

function codecArgsForFormat(
  format: AudioOutputFormat,
  sampleRate: number,
  channels: number,
  bitrate = "192k"
): string[] {
  const common = ["-ar", String(sampleRate), "-ac", String(channels)];
  switch (format) {
    case "mp3":
      return [...common, "-c:a", "libmp3lame", "-b:a", bitrate];
    case "m4a":
    case "aac":
      return [...common, "-c:a", "aac", "-b:a", bitrate];
    case "flac":
      return [...common, "-c:a", "flac"];
    case "ogg":
      return [...common, "-c:a", "libvorbis", "-b:a", bitrate];
    case "wav":
    default:
      return [...common, "-c:a", "pcm_s16le"];
  }
}

export async function renderProject(opts: RenderOptions): Promise<{
  outPath: string;
  format: AudioOutputFormat;
  duration: number;
  sampleRate: number;
  channels: number;
}> {
  const check = await checkProject(opts.projectDir);
  if (!check.ok) {
    const errors = check.issues.filter((i) => i.level === "error").map((i) => i.message);
    throw new Error(`Project check failed:\n${errors.join("\n")}`);
  }

  const { mix } = loadMixConfig(opts.projectDir);
  const plan = buildFfmpegPlan(mix, check.tracks, check.duration);
  const format = opts.format ?? inferFormat(opts.outPath);
  const resolvedOut = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  const args = [
    "-y",
    "-hide_banner",
    "-loglevel",
    "error",
    ...plan.inputArgs,
    "-filter_complex",
    plan.filterComplex,
    "-map",
    plan.outputMap,
    ...codecArgsForFormat(format, plan.sampleRate, plan.channels, opts.bitrate),
    resolvedOut,
  ];

  await execFileAsync("ffmpeg", args, { maxBuffer: 20 * 1024 * 1024 });

  return {
    outPath: resolvedOut,
    format,
    duration: plan.duration,
    sampleRate: plan.sampleRate,
    channels: plan.channels,
  };
}

export async function sliceAudioFile(opts: SliceOptions): Promise<{
  outPath: string;
  duration: number;
}> {
  const absIn = path.resolve(opts.inputPath);
  if (!fs.existsSync(absIn)) {
    throw new Error(`Input audio file not found: ${absIn}`);
  }

  const probe = await probeAudioFile(absIn, false);
  const inSec = Math.max(0, opts.inSec ?? 0);
  if (inSec >= probe.duration && probe.duration > 0) {
    throw new Error(`Slice start (${inSec}s) exceeds file duration (${probe.duration.toFixed(2)}s).`);
  }

  const maxAvail = Math.max(0.01, probe.duration - inSec);
  const duration = opts.durationSec ? Math.min(opts.durationSec, maxAvail) : maxAvail;
  const resolvedOut = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });

  const args = ["-y", "-hide_banner", "-loglevel", "error"];
  if (inSec > 0) {
    args.push("-ss", inSec.toFixed(4));
  }
  args.push("-t", duration.toFixed(4), "-i", absIn);

  const filters: string[] = [`atrim=0:${duration.toFixed(4)}`, "asetpts=PTS-STARTPTS"];
  if (opts.gainDb && Math.abs(opts.gainDb) > 1e-4) {
    filters.push(`volume=${opts.gainDb}dB`);
  }
  if (opts.fadeInSec && opts.fadeInSec > 0) {
    filters.push(`afade=t=in:st=0:d=${Math.min(opts.fadeInSec, duration).toFixed(4)}`);
  }
  if (opts.fadeOutSec && opts.fadeOutSec > 0) {
    const fo = Math.min(opts.fadeOutSec, duration);
    filters.push(`afade=t=out:st=${Math.max(0, duration - fo).toFixed(4)}:d=${fo.toFixed(4)}`);
  }

  const format = inferFormat(resolvedOut);
  args.push(
    "-af",
    filters.join(","),
    ...codecArgsForFormat(format, opts.sampleRate ?? probe.sampleRate, probe.channels),
    resolvedOut
  );

  await execFileAsync("ffmpeg", args, { maxBuffer: 20 * 1024 * 1024 });

  return {
    outPath: resolvedOut,
    duration,
  };
}
