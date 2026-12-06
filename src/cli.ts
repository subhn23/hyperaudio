#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { checkProject, probeAudioFile, resolveProjectDir } from "./core/project.js";
import {
  type AudioOutputFormat,
  loudnessReport,
  renderBatch,
  renderProject,
  renderRegions,
  renderStems,
  sliceAudioFile,
} from "./core/renderer.js";
import { renderSpectrogram } from "./core/spectrogram.js";
import { renderWaveformSnapshot } from "./core/waveform.js";
import { analyzeAudio, detectBeats, trimSilence } from "./core/analysis.js";
import { applyPreset, PRESETS } from "./core/presets.js";
import { startMcpServer } from "./mcp/server.js";
import { startPreviewServer } from "./studio/server.js";

const program = new Command();

program
  .name("hyperaudio")
  .description("Code-first multi-track audio editor, mixer, and mastering studio for AI agents and humans")
  .version("0.1.0");

program
  .command("init [dir]")
  .description("Scaffold a new Hyperaudio project")
  .action((dir) => {
    const targetDir = resolveProjectDir(dir);
    fs.mkdirSync(path.join(targetDir, "assets"), { recursive: true });

    const config = {
      name: path.basename(targetDir),
      version: "1.0.0",
      entry: "mix.json",
      sampleRate: 48000,
      channels: 2,
    };
    fs.writeFileSync(
      path.join(targetDir, "hyperaudio.json"),
      JSON.stringify(config, null, 2)
    );

    const mix = {
      version: "1.0",
      duration: 30,
      sampleRate: 48000,
      channels: 2,
      master: {
        gainDb: 0,
        loudnorm: {
          enabled: true,
          targetI: -16,
          targetTP: -1.5,
          targetLRA: 11,
        },
        limiter: {
          enabled: true,
          limitDb: -1,
        },
      },
      tracks: [
        {
          id: "voice",
          name: "Voiceover",
          role: "voice",
          gainDb: 0,
          pan: 0,
          mute: false,
          solo: false,
          eq: {
            highpassHz: 80,
            bands: [],
          },
          compressor: {
            enabled: true,
            thresholdDb: -18,
            ratio: 3,
            attackMs: 10,
            releaseMs: 120,
            makeupDb: 0,
          },
          clips: [],
        },
        {
          id: "bgm",
          name: "Background Music",
          role: "music",
          gainDb: -10,
          pan: 0,
          mute: false,
          solo: false,
          duck: {
            byTrack: "voice",
            thresholdDb: -28,
            ratio: 6,
            attackMs: 40,
            releaseMs: 350,
            makeupDb: 0,
          },
          clips: [],
        },
      ],
    };

    fs.writeFileSync(
      path.join(targetDir, "mix.json"),
      JSON.stringify(mix, null, 2)
    );
    console.log(`Initialized Hyperaudio project in ${targetDir}`);
  });

program
  .command("check [dir]")
  .description("Validate mix.json, local audio assets, timings, and ducking graph")
  .action(async (dir) => {
    const targetDir = resolveProjectDir(dir);
    const result = await checkProject(targetDir);
    console.log(JSON.stringify(result, null, 2));
    if (!result.ok) process.exit(1);
  });

program
  .command("probe <file>")
  .description("Inspect an audio file's duration, codec, sample rate, and optional LUFS loudness")
  .option("--loudness", "Measure integrated LUFS and true peak")
  .action(async (file, opts) => {
    const info = await probeAudioFile(file, Boolean(opts.loudness));
    console.log(JSON.stringify(info, null, 2));
  });

program
  .command("slice <input>")
  .description("Extract and fade a segment from a long audio file")
  .requiredOption("-o, --out <path>", "Output audio file path")
  .option("--in <seconds>", "Start offset in seconds", "0")
  .option("--duration <seconds>", "Segment duration in seconds")
  .option("--fade-in <seconds>", "Fade-in duration in seconds", "0")
  .option("--fade-out <seconds>", "Fade-out duration in seconds", "0")
  .option("--gain <db>", "Gain adjustment in dB", "0")
  .action(async (input, opts) => {
    const res = await sliceAudioFile({
      inputPath: input,
      outPath: opts.out,
      inSec: Number(opts.in),
      durationSec: opts.duration ? Number(opts.duration) : undefined,
      fadeInSec: Number(opts.fadeIn),
      fadeOutSec: Number(opts.fadeOut),
      gainDb: Number(opts.gain),
    });
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command("snapshot [dir]")
  .description("Render a multi-track waveform timeline PNG (or SVG) for visual inspection")
  .option("--track <id>", "Specific track ID")
  .option("-o, --out <path>", "Output PNG or SVG path", ".hyperaudio/waveform.png")
  .action(async (dir, opts) => {
    const targetDir = resolveProjectDir(dir);
    const saved = await renderWaveformSnapshot({
      projectDir: targetDir,
      outPath: path.resolve(targetDir, opts.out),
      trackId: opts.track,
    });
    console.log("Snapshot:", saved);
  });

function collectMetadata(opts: Record<string, string | undefined>): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const k of ["title", "artist", "album", "genre", "comment"]) if (opts[k]) out[k] = opts[k]!;
  if (opts.year) out.date = opts.year;
  return Object.keys(out).length ? out : undefined;
}

function parseBitDepth(v: string): 16 | 24 | 32 {
  const n = Number(v);
  if (![16, 24, 32].includes(n)) throw new Error("--bit-depth must be 16, 24 or 32");
  return n as 16 | 24 | 32;
}

const progress = (quiet?: boolean) =>
  quiet ? undefined : (p: { stage: string; fraction: number }) => process.stderr.write(`\r[${p.stage}] ${(p.fraction * 100).toFixed(0)}%   `);

program
  .command("render [dir]")
  .description("Render mix project to WAV, MP3, M4A, FLAC, or OGG (optionally stems / regions)")
  .option("-o, --out <path>", "Output audio file path (or directory for --stems / --regions)")
  .option("--format <fmt>", "Override output format (wav|mp3|m4a|aac|flac|ogg)")
  .option("--bitrate <rate>", "Bitrate for lossy formats (e.g. 192k, 320k)", "192k")
  .option("--bit-depth <bits>", "PCM bit depth for wav/flac (16|24|32)", "16")
  .option("--no-dither", "Disable triangular dither when reducing to 16-bit")
  .option("--sample-rate <hz>", "Override output sample rate")
  .option("--channels <n>", "Override output channels (1|2)")
  .option("--stems", "Export each track/bus as its own pre-master stem into the --out directory")
  .option("--stems-master", "With --stems: apply the master chain to stems")
  .option("--regions", "Export each marker region (marker with `end`) into the --out directory")
  .option("--start <sec>", "Export only from this time")
  .option("--end <sec>", "Export only until this time")
  .option("--title <text>", "Metadata: title")
  .option("--artist <text>", "Metadata: artist")
  .option("--album <text>", "Metadata: album")
  .option("--year <text>", "Metadata: year/date")
  .option("--genre <text>", "Metadata: genre")
  .option("--comment <text>", "Metadata: comment")
  .option("--cover <image>", "Cover art for mp3/m4a/flac")
  .option("--quiet", "Suppress progress output")
  .action(async (dir, opts) => {
    const targetDir = resolveProjectDir(dir);
    if (!opts.out) throw new Error("--out is required");
    const common = {
      projectDir: targetDir,
      format: opts.format as AudioOutputFormat | undefined,
      bitrate: opts.bitrate,
      bitDepth: parseBitDepth(opts.bitDepth),
      dither: opts.dither,
      sampleRate: opts.sampleRate ? Number(opts.sampleRate) : undefined,
      channels: opts.channels ? (Number(opts.channels) as 1 | 2) : undefined,
      metadata: collectMetadata(opts),
      coverArt: opts.cover as string | undefined,
      onProgress: progress(opts.quiet),
    };
    let res: unknown;
    if (opts.stems) {
      res = await renderStems({ ...common, outDir: path.resolve(targetDir, opts.out), withMaster: Boolean(opts.stemsMaster) });
    } else if (opts.regions) {
      res = await renderRegions({ ...common, outDir: path.resolve(targetDir, opts.out) });
    } else {
      res = await renderProject({
        ...common,
        outPath: path.resolve(targetDir, opts.out),
        range:
          opts.start !== undefined || opts.end !== undefined
            ? { start: Number(opts.start ?? 0), end: Number(opts.end ?? Number.MAX_SAFE_INTEGER) }
            : undefined,
      });
    }
    if (!opts.quiet) process.stderr.write("\n");
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command("batch <root>")
  .description("Render every project folder directly under <root>")
  .option("--ext <ext>", "Output extension (wav|mp3|m4a|flac|ogg)", "wav")
  .option("--out-dir <dir>", "Put all renders in one directory (default: inside each project)")
  .option("--bitrate <rate>", "Bitrate for lossy formats", "192k")
  .action(async (root, opts) => {
    const results = await renderBatch(root, { ext: opts.ext, outDir: opts.outDir, bitrate: opts.bitrate });
    console.log(JSON.stringify(results, null, 2));
    if (results.some((r) => !r.ok)) process.exit(1);
  });

program
  .command("loudness [dir]")
  .description("Per-track (pre-master) and final master loudness report")
  .action(async (dir) => {
    console.log(JSON.stringify(await loudnessReport(resolveProjectDir(dir)), null, 2));
  });

program
  .command("spectrogram <target>")
  .description("Render a spectrogram PNG of an audio file or a project's mix")
  .option("-o, --out <path>", "Output PNG path", ".hyperaudio/spectrogram.png")
  .option("--track <id>", "Project mode: only this track")
  .option("--width <px>", "Width", "1400")
  .option("--height <px>", "Height", "480")
  .option("--color <mode>", "Color mode (intensity, rainbow, fire, ...)", "intensity")
  .option("--scale <scale>", "lin | log | sqrt | cbrt", "log")
  .action(async (target, opts) => {
    const base = fs.existsSync(target) && fs.statSync(target).isDirectory() ? path.resolve(target) : process.cwd();
    const saved = await renderSpectrogram({
      target,
      outPath: path.resolve(base, opts.out),
      trackId: opts.track,
      width: Number(opts.width),
      height: Number(opts.height),
      color: opts.color,
      scale: opts.scale,
    });
    console.log("Spectrogram:", saved);
  });

program
  .command("preview [dir]")
  .description("Start local Web Studio UI with multi-track waveforms and live reload")
  .option("-p, --port <number>", "Port number", "4500")
  .action((dir, opts) => {
    const targetDir = resolveProjectDir(dir);
    startPreviewServer(targetDir, Number(opts.port));
  });

program
  .command("analyze <file>")
  .description("Report LUFS, true peak, LRA, peak/RMS, DC offset, clipping and silence ranges")
  .option("--silence-threshold <db>", "Silence threshold in dB", "-50")
  .option("--silence-min <seconds>", "Minimum silence length in seconds", "0.3")
  .option("--no-loudness", "Skip LUFS measurement")
  .action(async (file, opts) => {
    const res = await analyzeAudio(file, {
      silenceThresholdDb: Number(opts.silenceThreshold),
      silenceMinSec: Number(opts.silenceMin),
      loudness: opts.loudness,
    });
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command("trim-silence <input>")
  .description("Remove leading/trailing (or all long) silences into a new file")
  .requiredOption("-o, --out <path>", "Output audio file path")
  .option("--threshold <db>", "Silence threshold in dB", "-45")
  .option("--min-silence <ms>", "Minimum silence length to remove (ms)", "300")
  .option("--keep <ms>", "Padding kept around speech (ms)", "100")
  .option("--mode <mode>", "edges | all", "all")
  .action(async (input, opts) => {
    if (!["edges", "all"].includes(opts.mode)) throw new Error("--mode must be edges or all");
    const res = await trimSilence({
      inputPath: input,
      outPath: opts.out,
      thresholdDb: Number(opts.threshold),
      minSilenceMs: Number(opts.minSilence),
      keepMs: Number(opts.keep),
      mode: opts.mode,
    });
    console.log(JSON.stringify(res, null, 2));
  });

program
  .command("beats <file>")
  .description("Detect tempo, beat grid and onsets (JSON) for syncing cuts to video timelines")
  .option("-o, --out <path>", "Write JSON to a file instead of stdout")
  .action(async (file, opts) => {
    const res = await detectBeats(file);
    const json = JSON.stringify(res, null, 2);
    if (opts.out) {
      fs.mkdirSync(path.dirname(path.resolve(opts.out)), { recursive: true });
      fs.writeFileSync(opts.out, json);
      console.log(`Wrote ${opts.out} (bpm ${res.bpm}, ${res.beats.length} beats, ${res.onsets.length} onsets)`);
    } else console.log(json);
  });

const preset = program.command("preset").description("Voice / mastering presets");
preset
  .command("list")
  .description("List built-in presets")
  .action(() => {
    for (const [name, p] of Object.entries(PRESETS)) console.log(`${name.padEnd(14)} ${p.description}`);
  });
preset
  .command("add <name> [dir]")
  .description("Apply a preset to a track (and master) of the project's mix.json")
  .option("--track <id>", "Target track id (default: first track matching the preset role)")
  .action((name, dir, opts) => {
    console.log(JSON.stringify(applyPreset(resolveProjectDir(dir), name, { trackId: opts.track }), null, 2));
  });

program
  .command("mcp [dir]")
  .description("Start mandatory stdio MCP server for AI agents")
  .action(async (dir) => {
    await startMcpServer(dir);
  });

program.parse();
