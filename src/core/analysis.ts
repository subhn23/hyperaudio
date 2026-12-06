import { execFile, spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import { probeAudioFile } from "./project.js";

const execFileAsync = promisify(execFile);

export interface SilenceRange {
  start: number;
  end: number;
  duration: number;
}

export interface AnalysisResult {
  path: string;
  duration: number;
  sampleRate: number;
  channels: number;
  /** Sample peak, dBFS */
  peakDb: number;
  /** Overall RMS, dBFS */
  rmsDb: number;
  /** Mean sample value per channel (DC offset, linear -1..1) */
  dcOffset: number[];
  /** Samples at or beyond 0.999 full-scale */
  clippedSamples: number;
  loudness?: { integratedLufs: number; truePeakDbTp: number; lra: number };
  silences: SilenceRange[];
}

const toDb = (lin: number) => (lin > 0 ? 20 * Math.log10(lin) : -Infinity);
const round = (n: number, d = 2) => (Number.isFinite(n) ? Number(n.toFixed(d)) : n);

/** Stream-decode to interleaved float32 and compute peak / RMS / DC / clipping without loading the file. */
async function sampleStats(absPath: string, channels: number) {
  return new Promise<{ peak: number; rms: number; dc: number[]; clipped: number }>((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-v", "error", "-i", absPath, "-ac", String(channels), "-f", "f32le", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    let err = "";
    let carry: Buffer = Buffer.alloc(0);
    let peak = 0;
    let sumSq = 0;
    let count = 0;
    let clipped = 0;
    const sums = new Array<number>(channels).fill(0);
    const counts = new Array<number>(channels).fill(0);
    let sampleIdx = 0;
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.stdout.on("data", (chunk: Buffer) => {
      const buf = carry.length ? Buffer.concat([carry, chunk]) : chunk;
      const usable = buf.length - (buf.length % 4);
      for (let i = 0; i < usable; i += 4) {
        const v = buf.readFloatLE(i);
        const a = Math.abs(v);
        if (a > peak) peak = a;
        if (a >= 0.999) clipped++;
        sumSq += v * v;
        count++;
        const ch = sampleIdx % channels;
        sums[ch] += v;
        counts[ch]++;
        sampleIdx++;
      }
      carry = buf.subarray(usable);
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`ffmpeg decode failed: ${err}`));
      resolve({
        peak,
        rms: count ? Math.sqrt(sumSq / count) : 0,
        dc: sums.map((s, i) => (counts[i] ? s / counts[i] : 0)),
        clipped,
      });
    });
  });
}

export async function detectSilences(
  absPath: string,
  thresholdDb = -50,
  minDurationSec = 0.3
): Promise<SilenceRange[]> {
  const { stderr } = await execFileAsync(
    "ffmpeg",
    ["-hide_banner", "-nostats", "-i", absPath, "-af", `silencedetect=noise=${thresholdDb}dB:d=${minDurationSec}`, "-f", "null", "-"],
    { maxBuffer: 20 * 1024 * 1024 }
  );
  const out: SilenceRange[] = [];
  let start: number | undefined;
  for (const line of stderr.split("\n")) {
    const s = line.match(/silence_start:\s*(-?[\d.]+)/);
    if (s) start = Math.max(0, Number(s[1]));
    const e = line.match(/silence_end:\s*(-?[\d.]+)\s*\|\s*silence_duration:\s*([\d.]+)/);
    if (e && start !== undefined) {
      out.push({ start: round(start, 3), end: round(Number(e[1]), 3), duration: round(Number(e[2]), 3) });
      start = undefined;
    }
  }
  return out;
}

export async function analyzeAudio(
  filePath: string,
  opts: { silenceThresholdDb?: number; silenceMinSec?: number; loudness?: boolean } = {}
): Promise<AnalysisResult> {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) throw new Error(`Audio file not found: ${absPath}`);
  const info = await probeAudioFile(absPath, opts.loudness !== false);
  const channels = Math.min(2, Math.max(1, info.channels));
  const [stats, silences] = await Promise.all([
    sampleStats(absPath, channels),
    detectSilences(absPath, opts.silenceThresholdDb, opts.silenceMinSec),
  ]);
  return {
    path: absPath,
    duration: round(info.duration, 3),
    sampleRate: info.sampleRate,
    channels: info.channels,
    peakDb: round(toDb(stats.peak)),
    rmsDb: round(toDb(stats.rms)),
    dcOffset: stats.dc.map((d) => round(d, 5)),
    clippedSamples: stats.clipped,
    loudness: info.loudness
      ? {
          integratedLufs: info.loudness.integratedLufs,
          truePeakDbTp: info.loudness.truePeakDbTp,
          lra: info.loudness.lra,
        }
      : undefined,
    silences,
  };
}

// --- Silence trimming -------------------------------------------------------

export interface TrimSilenceOptions {
  inputPath: string;
  outPath: string;
  thresholdDb?: number;
  /** Silence shorter than this is kept (ms) */
  minSilenceMs?: number;
  /** Padding left around speech (ms) */
  keepMs?: number;
  /** "edges": trim only leading/trailing silence; "all": also collapse internal silences */
  mode?: "edges" | "all";
}

export async function trimSilence(opts: TrimSilenceOptions): Promise<{
  outPath: string;
  inputDuration: number;
  outputDuration: number;
}> {
  const absIn = path.resolve(opts.inputPath);
  if (!fs.existsSync(absIn)) throw new Error(`Input audio file not found: ${absIn}`);
  const thr = opts.thresholdDb ?? -45;
  const minSil = (opts.minSilenceMs ?? 300) / 1000;
  const keep = (opts.keepMs ?? 100) / 1000;
  const mode = opts.mode ?? "all";

  // Deterministic: detect silences, then drop the interior of each (keeping `keep` s of padding)
  const probeIn = await probeAudioFile(absIn);
  const silences = await detectSilences(absIn, thr, Math.max(0.05, minSil));
  const cuts: Array<[number, number]> = [];
  for (const sil of silences) {
    const atStart = sil.start <= 0.001;
    const atEnd = sil.end >= probeIn.duration - 0.02;
    if (mode === "edges" && !atStart && !atEnd) continue;
    const from = atStart ? 0 : sil.start + keep;
    const to = atEnd ? probeIn.duration : sil.end - keep;
    if (to - from > 0.01) cuts.push([from, to]);
  }
  const select = cuts.length
    ? `aselect='not(${cuts.map(([a, b]) => `between(t,${a.toFixed(4)},${b.toFixed(4)})`).join("+")})',asetpts=N/SR/TB`
    : "anull";
  const filter = select;

  const probe = probeIn;
  const out = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(out), { recursive: true });
  const ext = path.extname(out).toLowerCase();
  const codec =
    ext === ".mp3" ? ["-c:a", "libmp3lame", "-b:a", "192k"] :
    ext === ".m4a" ? ["-c:a", "aac", "-b:a", "192k"] :
    ext === ".flac" ? ["-c:a", "flac"] :
    ext === ".ogg" ? ["-c:a", "libvorbis", "-b:a", "192k"] :
    ["-c:a", "pcm_s16le"];
  await execFileAsync("ffmpeg", ["-y", "-hide_banner", "-loglevel", "error", "-i", absIn, "-af", filter, ...codec, out]);
  const outProbe = await probeAudioFile(out);
  return { outPath: out, inputDuration: round(probe.duration, 3), outputDuration: round(outProbe.duration, 3) };
}

// --- Beat / onset detection --------------------------------------------------

export interface BeatAnalysis {
  path: string;
  duration: number;
  bpm: number;
  /** Beat grid aligned to the strongest onset phase (seconds) */
  beats: number[];
  /** Detected onset times (seconds) */
  onsets: number[];
}

const BEAT_SR = 22050;
const HOP = 512;

export async function detectBeats(filePath: string): Promise<BeatAnalysis> {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) throw new Error(`Audio file not found: ${absPath}`);
  const pcm = await new Promise<Buffer>((resolve, reject) => {
    const child = spawn("ffmpeg", ["-v", "error", "-i", absPath, "-ac", "1", "-ar", String(BEAT_SR), "-f", "f32le", "pipe:1"], {
      stdio: ["ignore", "pipe", "pipe"],
    });
    const chunks: Buffer[] = [];
    let err = "";
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => (err += d.toString()));
    child.on("error", reject);
    child.on("close", (c) => (c === 0 ? resolve(Buffer.concat(chunks)) : reject(new Error(err))));
  });
  const n = Math.floor(pcm.length / 4);
  const duration = n / BEAT_SR;

  // Short-time energy of a first-difference (high-passed) signal -> onset strength
  const frames = Math.floor(n / HOP);
  const energy = new Float64Array(frames);
  let prev = 0;
  for (let f = 0; f < frames; f++) {
    let e = 0;
    for (let i = 0; i < HOP; i++) {
      const v = pcm.readFloatLE((f * HOP + i) * 4);
      const d = v - prev;
      prev = v;
      e += d * d;
    }
    energy[f] = Math.log1p(1000 * Math.sqrt(e / HOP));
  }
  const flux = new Float64Array(frames);
  for (let f = 1; f < frames; f++) flux[f] = Math.max(0, energy[f] - energy[f - 1]);

  // Adaptive-threshold peak picking
  const fps = BEAT_SR / HOP;
  const win = Math.round(fps * 0.5);
  const onsets: number[] = [];
  const strength: number[] = [];
  let lastPeak = -Infinity;
  for (let f = 1; f < frames - 1; f++) {
    let mean = 0;
    let cnt = 0;
    for (let k = Math.max(0, f - win); k < Math.min(frames, f + win); k++) {
      mean += flux[k];
      cnt++;
    }
    mean /= cnt;
    if (flux[f] > flux[f - 1] && flux[f] >= flux[f + 1] && flux[f] > mean * 1.5 + 0.02 && f - lastPeak > fps * 0.08) {
      onsets.push(Number(((f * HOP) / BEAT_SR).toFixed(3)));
      strength.push(flux[f]);
      lastPeak = f;
    }
  }

  // Tempo from autocorrelation of the onset envelope (60..200 BPM)
  let bpm = 0;
  if (frames > fps * 2) {
    const minLag = Math.floor((fps * 60) / 200);
    const maxLag = Math.ceil((fps * 60) / 60);
    let best = -Infinity;
    let bestLag = minLag;
    for (let lag = minLag; lag <= maxLag; lag++) {
      let sum = 0;
      for (let f = lag; f < frames; f++) sum += flux[f] * flux[f - lag];
      // mild preference toward ~120 BPM to avoid octave errors
      const bpmAtLag = (60 * fps) / lag;
      const weight = Math.exp(-0.5 * Math.pow(Math.log2(bpmAtLag / 120), 2));
      const score = (sum / (frames - lag)) * weight;
      if (score > best) {
        best = score;
        bestLag = lag;
      }
    }
    bpm = (60 * fps) / bestLag;
  }

  // Beat grid: choose the phase whose grid points align best with onsets
  const beats: number[] = [];
  if (bpm > 0 && onsets.length > 0) {
    const period = 60 / bpm;
    let bestPhase = 0;
    let bestScore = -Infinity;
    const steps = 40;
    for (let s = 0; s < steps; s++) {
      const phase = (s / steps) * period;
      let score = 0;
      onsets.forEach((o, i) => {
        const off = ((o - phase) % period + period) % period;
        const dist = Math.min(off, period - off);
        score += strength[i] * Math.exp(-Math.pow(dist / (period * 0.08), 2));
      });
      if (score > bestScore) {
        bestScore = score;
        bestPhase = phase;
      }
    }
    for (let t = bestPhase; t < duration; t += period) beats.push(Number(t.toFixed(3)));
  }

  return { path: absPath, duration: round(duration, 3), bpm: round(bpm, 1), beats, onsets };
}
