import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { buildFfmpegPlan, buildMasterChain, type LoudnessMeasurement } from "./dsp.js";
import type { MixConfig } from "./schema.js";
import { checkProject, loadMixConfig, probeAudioFile } from "./project.js";

const execFileAsync = promisify(execFile);

export type AudioOutputFormat = "wav" | "mp3" | "m4a" | "aac" | "flac" | "ogg";

export interface RenderOptions {
  projectDir: string;
  outPath: string;
  format?: AudioOutputFormat;
  bitrate?: string;
  /** PCM bit depth for wav/flac (default 16) */
  bitDepth?: BitDepth;
  /** Triangular dither when reducing to 16-bit (default true) */
  dither?: boolean;
  /** Override output sample rate / channel count */
  sampleRate?: number;
  channels?: 1 | 2;
  onProgress?: (p: RenderProgress) => void;
  /** Render a single track/bus (with its inputs and ducking sources) as a stem */
  stemOf?: string;
  /** Skip master chain (gain/EQ/comp/fx/loudnorm/limiter); used for stems */
  skipMaster?: boolean;
  /** Export only [start, end) seconds of the mix */
  range?: { start: number; end: number };
  /** Tags written to the file; merged over `hyperaudio.json` metadata */
  metadata?: Record<string, string>;
  /** Cover art image (mp3, m4a, flac) */
  coverArt?: string;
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

export type BitDepth = 16 | 24 | 32;

function codecArgsForFormat(
  format: AudioOutputFormat,
  sampleRate: number,
  channels: number,
  bitrate = "192k",
  bitDepth: BitDepth = 16
): string[] {
  const common = ["-ar", String(sampleRate), "-ac", String(channels)];
  switch (format) {
    case "mp3":
      return [...common, "-c:a", "libmp3lame", "-b:a", bitrate];
    case "m4a":
    case "aac":
      return [...common, "-c:a", "aac", "-b:a", bitrate];
    case "flac":
      // FLAC supports up to 24-bit integer
      return bitDepth === 16
        ? [...common, "-c:a", "flac", "-sample_fmt", "s16"]
        : [...common, "-c:a", "flac", "-sample_fmt", "s32", "-bits_per_raw_sample", "24"];
    case "ogg":
      return [...common, "-c:a", "libvorbis", "-b:a", bitrate];
    case "wav":
    default: {
      const codec = bitDepth === 24 ? "pcm_s24le" : bitDepth === 32 ? "pcm_f32le" : "pcm_s16le";
      return [...common, "-c:a", codec];
    }
  }
}

export interface RenderProgress {
  stage: "mix" | "measure" | "master";
  /** 0..1 within the whole render */
  fraction: number;
}

export interface RenderResult {
  outPath: string;
  format: AudioOutputFormat;
  duration: number;
  sampleRate: number;
  channels: number;
  bitDepth: BitDepth;
  measuredLufs?: number;
}

/** Run ffmpeg, reporting progress (0..1) parsed from `-progress pipe:1`. */
function runFfmpeg(
  args: string[],
  durationSec: number,
  onProgress?: (fraction: number) => void
): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-y", "-hide_banner", "-nostats", "-loglevel", "error", "-progress", "pipe:1", ...args],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let stderr = "";
    let buf = "";
    child.stdout.on("data", (d: Buffer) => {
      buf += d.toString();
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        const m = line.match(/^out_time_(?:us|ms)=(\d+)/);
        if (m && onProgress && durationSec > 0) {
          onProgress(Math.min(1, Number(m[1]) / 1e6 / durationSec));
        }
      }
    });
    child.stderr.on("data", (d: Buffer) => {
      stderr += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) reject(new Error(`ffmpeg failed (${code}): ${stderr.trim()}`));
      else resolve(stderr);
    });
  });
}

function rangeArgs(range?: { start: number; end: number }): string[] {
  return range ? ["-ss", range.start.toFixed(4), "-t", (range.end - range.start).toFixed(4)] : [];
}

async function measureLoudness(
  wavPath: string,
  mix: MixConfig,
  range?: { start: number; end: number }
): Promise<LoudnessMeasurement | undefined> {
  const ln = mix.master.loudnorm;
  if (!ln?.enabled) return undefined;
  const { stderr } = await execFileAsync(
    "ffmpeg",
    [
      "-hide_banner",
      "-nostats",
      ...rangeArgs(range),
      "-i",
      wavPath,
      "-af",
      `loudnorm=I=${ln.targetI}:TP=${ln.targetTP}:LRA=${ln.targetLRA}:print_format=json`,
      "-f",
      "null",
      "-",
    ],
    { maxBuffer: 10 * 1024 * 1024 }
  );
  const m = stderr.match(/\{[^{}]*"input_i"[^{}]*\}/);
  if (!m) return undefined;
  const parsed = JSON.parse(m[0]) as LoudnessMeasurement;
  // Digital silence reports -inf: nothing to normalise
  if (!Number.isFinite(Number(parsed.input_i))) return undefined;
  return parsed;
}

export async function renderProject(opts: RenderOptions): Promise<RenderResult> {
  const check = await checkProject(opts.projectDir);
  if (!check.ok) {
    const errors = check.issues.filter((i) => i.level === "error").map((i) => i.message);
    throw new Error(`Project check failed:\n${errors.join("\n")}`);
  }

  const { config, mix } = loadMixConfig(opts.projectDir);
  if (opts.range && (opts.range.end <= opts.range.start || opts.range.start < 0)) {
    throw new Error(`Invalid range ${opts.range.start}-${opts.range.end}`);
  }
  // Stage 1 renders the un-mastered mix; stage 2 applies a measured master chain.
  const plan = buildFfmpegPlan(mix, check.tracks, check.duration, { skipMaster: true, stemOf: opts.stemOf });
  const outDuration = opts.range
    ? Math.min(opts.range.end, plan.duration) - Math.min(opts.range.start, plan.duration)
    : plan.duration;
  const tags = { ...(config.metadata ?? {}), ...(opts.metadata ?? {}) };
  const format = opts.format ?? inferFormat(opts.outPath);
  const bitDepth = opts.bitDepth ?? 16;
  const outRate = opts.sampleRate ?? plan.sampleRate;
  const outChannels = opts.channels ?? plan.channels;
  const resolvedOut = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(resolvedOut), { recursive: true });
  const report = (stage: RenderProgress["stage"], lo: number, hi: number) =>
    opts.onProgress ? (f: number) => opts.onProgress!({ stage, fraction: lo + (hi - lo) * f }) : undefined;

  // Without loudnorm there is nothing to measure, so skip the large intermediate file.
  if (!opts.range && !opts.coverArt && (opts.skipMaster || !mix.master.loudnorm?.enabled)) {
    const chain = opts.skipMaster ? [] : buildMasterChain(mix);
    if (opts.dither !== false && bitDepth === 16 && (format === "wav" || format === "flac")) {
      chain.push("aresample=osf=s16:dither_method=triangular");
    }
    await runFfmpeg(
      [
        ...plan.inputArgs,
        "-filter_complex",
        chain.length ? `${plan.filterComplex};${plan.outputMap}${chain.join(",")}[out_final]` : plan.filterComplex,
        "-map",
        chain.length ? "[out_final]" : plan.outputMap,
        ...codecArgsForFormat(format, outRate, outChannels, opts.bitrate, bitDepth),
        ...Object.entries(tags).flatMap(([k, v]) => ["-metadata", `${k}=${v}`]),
        resolvedOut,
      ],
      plan.duration,
      report("mix", 0, 1)
    );
    opts.onProgress?.({ stage: "master", fraction: 1 });
    return { outPath: resolvedOut, format, duration: outDuration, sampleRate: outRate, channels: outChannels, bitDepth };
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "hyperaudio-"));
  const stage1 = path.join(tmpDir, "mix.wav");
  try {
    await runFfmpeg(
      [
        ...plan.inputArgs,
        "-filter_complex",
        plan.filterComplex,
        "-map",
        plan.outputMap,
        "-c:a",
        "pcm_f32le",
        stage1,
      ],
      plan.duration,
      report("mix", 0, 0.7)
    );

    opts.onProgress?.({ stage: "measure", fraction: 0.7 });
    const measured = opts.skipMaster ? undefined : await measureLoudness(stage1, mix, opts.range);
    const chain = opts.skipMaster
      ? []
      : buildMasterChain(
          measured || !mix.master.loudnorm?.enabled
            ? mix
            : { ...mix, master: { ...mix.master, loudnorm: undefined } },
          measured
        );
    if (opts.dither !== false && bitDepth === 16 && (format === "wav" || format === "flac")) {
      chain.push("aresample=osf=s16:dither_method=triangular");
    }

    const cover =
      opts.coverArt && ["mp3", "m4a", "aac", "flac"].includes(format) ? path.resolve(opts.coverArt) : undefined;
    if (opts.coverArt && !fs.existsSync(path.resolve(opts.coverArt))) {
      throw new Error(`Cover art not found: ${opts.coverArt}`);
    }
    const coverArgs = cover
      ? [
          "-i", cover, "-map", "0:a", "-map", "1:v", "-c:v", format === "flac" ? "copy" : "mjpeg",
          "-disposition:v", "attached_pic",
          ...(format === "mp3" ? ["-id3v2_version", "3", "-metadata:s:v", "title=Album cover"] : []),
        ]
      : [];
    await runFfmpeg(
      [
        ...rangeArgs(opts.range),
        "-i",
        stage1,
        ...coverArgs,
        ...(chain.length ? ["-af", chain.join(",")] : []),
        ...codecArgsForFormat(format, outRate, outChannels, opts.bitrate, bitDepth),
        ...Object.entries(tags).flatMap(([k, v]) => ["-metadata", `${k}=${v}`]),
        resolvedOut,
      ],
      outDuration,
      report("master", 0.75, 1)
    );
    opts.onProgress?.({ stage: "master", fraction: 1 });

    return {
      outPath: resolvedOut,
      format,
      duration: outDuration,
      sampleRate: outRate,
      channels: outChannels,
      bitDepth,
      measuredLufs: measured ? Number(measured.input_i) : undefined,
    };
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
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

// --- Stems, regions and batch ---------------------------------------------------

export interface StemsOptions extends Omit<RenderOptions, "outPath" | "stemOf" | "skipMaster" | "range"> {
  outDir: string;
  /** Only these track ids (default: every track/bus that has signal) */
  trackIds?: string[];
  /** Apply the master chain to stems too (default false: pre-master stems) */
  withMaster?: boolean;
}

/** Render each track/bus as an individual stem file (pre-master by default). */
export async function renderStems(opts: StemsOptions): Promise<{ outDir: string; stems: Array<{ trackId: string; outPath: string }> }> {
  const check = await checkProject(opts.projectDir);
  if (!check.ok) {
    throw new Error(`Project check failed:\n${check.issues.filter((i) => i.level === "error").map((i) => i.message).join("\n")}`);
  }
  const { mix } = loadMixConfig(opts.projectDir);
  const ext = opts.format ?? "wav";
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const ids = (opts.trackIds ?? mix.tracks.map((t) => t.id)).filter((id) => {
    const t = mix.tracks.find((x) => x.id === id);
    if (!t) throw new Error(`Track "${id}" not found.`);
    return !t.mute;
  });
  const stems: Array<{ trackId: string; outPath: string }> = [];
  for (const id of ids) {
    const rt = check.tracks.find((t) => t.id === id);
    const hasChildren = mix.tracks.some((t) => t.output === id);
    if ((!rt || rt.clips.length === 0) && !hasChildren) continue;
    const outPath = path.join(outDir, `${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.${ext}`);
    await renderProject({ ...opts, outPath, stemOf: id, skipMaster: !opts.withMaster });
    stems.push({ trackId: id, outPath });
  }
  return { outDir, stems };
}

/** Export each marker region (marker with `end`) as its own file. */
export async function renderRegions(
  opts: Omit<RenderOptions, "outPath" | "range"> & { outDir: string }
): Promise<{ outDir: string; regions: Array<{ id: string; label: string; start: number; end: number; outPath: string }> }> {
  const { mix } = loadMixConfig(opts.projectDir);
  const regions = mix.markers.filter((m) => m.end !== undefined && m.end > m.t);
  if (regions.length === 0) throw new Error('No regions defined: add markers with "end" to mix.json.');
  const outDir = path.resolve(opts.outDir);
  fs.mkdirSync(outDir, { recursive: true });
  const ext = opts.format ?? "wav";
  const out: Array<{ id: string; label: string; start: number; end: number; outPath: string }> = [];
  for (let i = 0; i < regions.length; i++) {
    const r = regions[i];
    const id = r.id ?? `region-${i + 1}`;
    const outPath = path.join(outDir, `${String(i + 1).padStart(2, "0")}-${id.replace(/[^a-zA-Z0-9._-]/g, "_")}.${ext}`);
    await renderProject({
      ...opts,
      outPath,
      range: { start: r.t, end: r.end! },
      metadata: { ...(opts.metadata ?? {}), ...(r.label ? { title: r.label } : {}), track: String(i + 1) },
    });
    out.push({ id, label: r.label, start: r.t, end: r.end!, outPath });
  }
  return { outDir, regions: out };
}

/** Render every project found directly under `rootDir` (a dir containing hyperaudio.json or mix.json). */
export async function renderBatch(
  rootDir: string,
  opts: Omit<RenderOptions, "projectDir" | "outPath"> & { ext?: string; outDir?: string }
): Promise<Array<{ project: string; outPath?: string; ok: boolean; error?: string }>> {
  const root = path.resolve(rootDir);
  const projects = fs
    .readdirSync(root, { withFileTypes: true })
    .filter((d) => d.isDirectory() && !d.name.startsWith(".") && d.name !== "node_modules")
    .map((d) => path.join(root, d.name))
    .filter((d) => fs.existsSync(path.join(d, "hyperaudio.json")) || fs.existsSync(path.join(d, "mix.json")));
  const results: Array<{ project: string; outPath?: string; ok: boolean; error?: string }> = [];
  for (const dir of projects) {
    const name = path.basename(dir);
    const outPath = path.join(opts.outDir ? path.resolve(opts.outDir) : dir, `${name}.${opts.ext ?? "wav"}`);
    try {
      await renderProject({ ...opts, projectDir: dir, outPath });
      results.push({ project: name, outPath, ok: true });
    } catch (err) {
      results.push({ project: name, ok: false, error: (err as Error).message.split("\n")[0] });
    }
  }
  return results;
}

export interface LoudnessReport {
  master: { measuredLufs?: number; finalLufs?: number; truePeakDbTp?: number };
  tracks: Array<{ trackId: string; integratedLufs: number; truePeakDbTp: number }>;
}

/** Per-track (pre-master stem) and final-master loudness. */
export async function loudnessReport(projectDir: string): Promise<LoudnessReport> {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "hyperaudio-loud-"));
  try {
    const stems = await renderStems({ projectDir, outDir: tmp, format: "wav", bitDepth: 32 });
    const tracks: LoudnessReport["tracks"] = [];
    for (const st of stems.stems) {
      const info = await probeAudioFile(st.outPath, true);
      if (info.loudness) {
        tracks.push({
          trackId: st.trackId,
          integratedLufs: info.loudness.integratedLufs,
          truePeakDbTp: info.loudness.truePeakDbTp,
        });
      }
    }
    const masterOut = path.join(tmp, "__master.wav");
    const res = await renderProject({ projectDir, outPath: masterOut, bitDepth: 32 });
    const info = await probeAudioFile(masterOut, true);
    return {
      master: {
        measuredLufs: res.measuredLufs,
        finalLufs: info.loudness?.integratedLufs,
        truePeakDbTp: info.loudness?.truePeakDbTp,
      },
      tracks,
    };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
