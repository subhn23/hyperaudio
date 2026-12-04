import { execFile } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import {
  type MixConfig,
  MixSchema,
  type ProjectConfig,
  ProjectConfigSchema,
} from "./schema.js";

const execFileAsync = promisify(execFile);

export interface CheckIssue {
  level: "error" | "warning";
  message: string;
}

export interface AudioProbeInfo {
  path: string;
  duration: number;
  sampleRate: number;
  channels: number;
  codec: string;
  bitRate?: number;
  formatName?: string;
  loudness?: {
    integratedLufs: number;
    truePeakDbTp: number;
    lra: number;
    thresholdLufs: number;
  };
}

export interface ResolvedClip {
  id: string;
  src: string;
  absPath: string;
  start: number;
  in: number;
  duration: number;
  sourceDuration: number;
  gainDb: number;
  fadeIn: number;
  fadeOut: number;
  loop: boolean;
  speed: number;
}

export interface ResolvedTrack {
  id: string;
  name: string;
  role: string;
  gainDb: number;
  pan: number;
  mute: boolean;
  solo: boolean;
  clips: ResolvedClip[];
}

export interface CheckResult {
  ok: boolean;
  projectDir: string;
  duration: number;
  tracks: ResolvedTrack[];
  issues: CheckIssue[];
}

export function resolveProjectDir(dir?: string): string {
  return path.resolve(dir ?? process.cwd());
}

export function loadProjectConfig(projectDir: string): ProjectConfig {
  const configPath = path.join(projectDir, "hyperaudio.json");
  if (!fs.existsSync(configPath)) {
    return ProjectConfigSchema.parse({ name: path.basename(projectDir) });
  }
  const raw = JSON.parse(fs.readFileSync(configPath, "utf-8"));
  return ProjectConfigSchema.parse(raw);
}

export function loadMixConfig(projectDir: string): { config: ProjectConfig; mix: MixConfig } {
  const config = loadProjectConfig(projectDir);
  const entryPath = path.join(projectDir, config.entry);
  if (!fs.existsSync(entryPath)) {
    throw new Error(`Missing mix entry file: ${config.entry}`);
  }
  const raw = JSON.parse(fs.readFileSync(entryPath, "utf-8"));
  const mix = MixSchema.parse(raw);
  return { config, mix };
}

export async function probeAudioFile(
  filePath: string,
  includeLoudness = false
): Promise<AudioProbeInfo> {
  const absPath = path.resolve(filePath);
  if (!fs.existsSync(absPath)) {
    throw new Error(`Audio file not found: ${absPath}`);
  }

  const { stdout } = await execFileAsync("ffprobe", [
    "-v",
    "error",
    "-print_format",
    "json",
    "-show_format",
    "-show_streams",
    "-select_streams",
    "a:0",
    absPath,
  ]);

  const parsed = JSON.parse(stdout) as {
    streams?: Array<{
      codec_name?: string;
      sample_rate?: string;
      channels?: number;
      duration?: string;
      bit_rate?: string;
    }>;
    format?: {
      duration?: string;
      bit_rate?: string;
      format_name?: string;
    };
  };

  const stream = parsed.streams?.[0];
  if (!stream) {
    throw new Error(`No audio stream found in: ${absPath}`);
  }

  const duration = Number(stream.duration ?? parsed.format?.duration ?? 0);
  const sampleRate = Number(stream.sample_rate ?? 48000);
  const channels = Number(stream.channels ?? 2);
  const bitRateRaw = stream.bit_rate ?? parsed.format?.bit_rate;

  const info: AudioProbeInfo = {
    path: absPath,
    duration: Number.isFinite(duration) ? duration : 0,
    sampleRate: Number.isFinite(sampleRate) ? sampleRate : 48000,
    channels: Number.isFinite(channels) ? channels : 2,
    codec: stream.codec_name ?? "unknown",
    bitRate: bitRateRaw ? Number(bitRateRaw) : undefined,
    formatName: parsed.format?.format_name,
  };

  if (includeLoudness) {
    const { stderr } = await execFileAsync(
      "ffmpeg",
      [
        "-hide_banner",
        "-nostats",
        "-i",
        absPath,
        "-af",
        "loudnorm=print_format=json",
        "-f",
        "null",
        "-",
      ],
      { maxBuffer: 10 * 1024 * 1024 }
    );
    const jsonMatch = stderr.match(/\{[\s\S]*"input_i"[\s\S]*\}/);
    if (jsonMatch) {
      const ln = JSON.parse(jsonMatch[0]) as {
        input_i?: string;
        input_tp?: string;
        input_lra?: string;
        input_thresh?: string;
      };
      info.loudness = {
        integratedLufs: Number(ln.input_i),
        truePeakDbTp: Number(ln.input_tp),
        lra: Number(ln.input_lra),
        thresholdLufs: Number(ln.input_thresh),
      };
    }
  }

  return info;
}

function isExternalUrl(ref: string): boolean {
  return /^(?:https?:)?\/\//i.test(ref.trim());
}

export async function checkProject(projectDir: string): Promise<CheckResult> {
  const resolvedDir = path.resolve(projectDir);
  const issues: CheckIssue[] = [];

  let config: ProjectConfig;
  try {
    config = loadProjectConfig(resolvedDir);
  } catch (err) {
    issues.push({
      level: "error",
      message: `Invalid hyperaudio.json: ${(err as Error).message}`,
    });
    return { ok: false, projectDir: resolvedDir, duration: 0, tracks: [], issues };
  }

  const entryPath = path.join(resolvedDir, config.entry);
  if (!fs.existsSync(entryPath)) {
    issues.push({ level: "error", message: `Missing entry file: ${config.entry}` });
    return { ok: false, projectDir: resolvedDir, duration: 0, tracks: [], issues };
  }

  let mix: MixConfig;
  try {
    const raw = JSON.parse(fs.readFileSync(entryPath, "utf-8"));
    mix = MixSchema.parse(raw);
  } catch (err) {
    issues.push({
      level: "error",
      message: `Invalid ${config.entry}: ${(err as Error).message}`,
    });
    return { ok: false, projectDir: resolvedDir, duration: 0, tracks: [], issues };
  }

  if (mix.tracks.length === 0) {
    issues.push({ level: "error", message: `No tracks defined in ${config.entry}.` });
  }

  const trackIds = new Set<string>();
  const clipIds = new Set<string>();
  const probeCache = new Map<string, AudioProbeInfo>();
  const resolvedTracks: ResolvedTrack[] = [];
  let maxEnd = 0;

  for (const track of mix.tracks) {
    if (trackIds.has(track.id)) {
      issues.push({ level: "error", message: `Duplicate track ID: "${track.id}"` });
    }
    trackIds.add(track.id);

    const resolvedClips: ResolvedClip[] = [];

    for (const clip of track.clips) {
      if (clipIds.has(clip.id)) {
        issues.push({ level: "error", message: `Duplicate clip ID: "${clip.id}"` });
      }
      clipIds.add(clip.id);

      if (isExternalUrl(clip.src)) {
        issues.push({
          level: "error",
          message: `External network audio URL is not allowed (must be local): ${clip.src}`,
        });
        continue;
      }

      const absPath = path.resolve(resolvedDir, clip.src);
      if (!fs.existsSync(absPath)) {
        issues.push({
          level: "error",
          message: `Broken local audio reference in track "${track.id}" clip "${clip.id}": ${clip.src}`,
        });
        continue;
      }

      let probe = probeCache.get(absPath);
      if (!probe) {
        try {
          probe = await probeAudioFile(absPath, false);
          probeCache.set(absPath, probe);
        } catch (err) {
          issues.push({
            level: "error",
            message: `Unreadable audio file "${clip.src}": ${(err as Error).message}`,
          });
          continue;
        }
      }

      if (clip.in >= probe.duration && probe.duration > 0) {
        issues.push({
          level: "error",
          message: `Clip "${clip.id}" in="${clip.in}s" exceeds source duration (${probe.duration.toFixed(2)}s).`,
        });
        continue;
      }

      const remaining = Math.max(0.01, (probe.duration - clip.in) / clip.speed);
      const effDuration = clip.duration ?? remaining;

      if (!clip.loop && clip.duration && clip.in + clip.duration * clip.speed > probe.duration + 0.05) {
        issues.push({
          level: "warning",
          message: `Clip "${clip.id}" requests ${(clip.in + clip.duration * clip.speed).toFixed(2)}s but "${clip.src}" is ${probe.duration.toFixed(2)}s (set "loop": true or shorten duration).`,
        });
      }

      if (clip.fadeIn + clip.fadeOut > effDuration) {
        issues.push({
          level: "warning",
          message: `Clip "${clip.id}" fadeIn + fadeOut (${(clip.fadeIn + clip.fadeOut).toFixed(2)}s) exceeds clip duration (${effDuration.toFixed(2)}s).`,
        });
      }

      if (!track.mute) {
        maxEnd = Math.max(maxEnd, clip.start + effDuration);
      }

      resolvedClips.push({
        id: clip.id,
        src: clip.src,
        absPath,
        start: clip.start,
        in: clip.in,
        duration: effDuration,
        sourceDuration: probe.duration,
        gainDb: clip.gainDb,
        fadeIn: clip.fadeIn,
        fadeOut: clip.fadeOut,
        loop: clip.loop,
        speed: clip.speed,
      });
    }

    resolvedTracks.push({
      id: track.id,
      name: track.name ?? track.id,
      role: track.role,
      gainDb: track.gainDb,
      pan: track.pan,
      mute: track.mute,
      solo: track.solo,
      clips: resolvedClips,
    });
  }

  // Validate ducking references and cycles
  const trackMap = new Map(mix.tracks.map((t) => [t.id, t]));
  for (const track of mix.tracks) {
    if (!track.duck) continue;
    const targetId = track.duck.byTrack;
    if (targetId === track.id) {
      issues.push({
        level: "error",
        message: `Track "${track.id}" cannot duck by itself.`,
      });
      continue;
    }
    const target = trackMap.get(targetId);
    if (!target) {
      issues.push({
        level: "error",
        message: `Track "${track.id}" duck.byTrack references missing track "${targetId}".`,
      });
      continue;
    }
    if (target.mute) {
      issues.push({
        level: "warning",
        message: `Track "${track.id}" ducks by "${targetId}", which is currently muted.`,
      });
    }

    // Cycle detection
    const visited = new Set<string>([track.id]);
    let cur = target;
    while (cur.duck) {
      if (visited.has(cur.id)) {
        issues.push({
          level: "error",
          message: `Circular ducking dependency detected involving track "${track.id}".`,
        });
        break;
      }
      visited.add(cur.id);
      const next = trackMap.get(cur.duck.byTrack);
      if (!next) break;
      cur = next;
    }
  }

  const totalDuration = mix.duration ?? maxEnd;
  if (totalDuration <= 0) {
    issues.push({
      level: "warning",
      message: "Mix has zero effective duration (no active clips or duration set).",
    });
  }

  const hasErrors = issues.some((i) => i.level === "error");
  return {
    ok: !hasErrors,
    projectDir: resolvedDir,
    duration: totalDuration,
    tracks: resolvedTracks,
    issues,
  };
}
