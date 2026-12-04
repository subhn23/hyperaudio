#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import { Command } from "commander";
import { checkProject, probeAudioFile, resolveProjectDir } from "./core/project.js";
import { type AudioOutputFormat, renderProject, sliceAudioFile } from "./core/renderer.js";
import { renderWaveformSnapshot } from "./core/waveform.js";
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

program
  .command("render [dir]")
  .description("Render mix project to WAV, MP3, M4A, FLAC, or OGG")
  .requiredOption("-o, --out <path>", "Output audio file path")
  .option("--format <fmt>", "Override output format (wav|mp3|m4a|aac|flac|ogg)")
  .option("--bitrate <rate>", "Bitrate for lossy formats (e.g. 192k, 320k)", "192k")
  .action(async (dir, opts) => {
    const targetDir = resolveProjectDir(dir);
    const res = await renderProject({
      projectDir: targetDir,
      outPath: path.resolve(targetDir, opts.out),
      format: opts.format as AudioOutputFormat | undefined,
      bitrate: opts.bitrate,
    });
    console.log(JSON.stringify(res, null, 2));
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
  .command("mcp [dir]")
  .description("Start mandatory stdio MCP server for AI agents")
  .action(async (dir) => {
    await startMcpServer(dir);
  });

program.parse();
