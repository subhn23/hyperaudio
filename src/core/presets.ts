import fs from "node:fs";
import path from "node:path";
import { loadProjectConfig } from "./project.js";
import { MixSchema } from "./schema.js";

type Json = Record<string, unknown>;

export interface Preset {
  description: string;
  /** Settings merged into a track (default target: first track with a matching role, else `--track`) */
  track?: Json;
  /** Role used to pick the default target track */
  role?: "voice" | "music" | "sfx" | "ambience" | "bus";
  /** Settings merged into the master bus */
  master?: Json;
}

export const PRESETS: Record<string, Preset> = {
  "voice-clean": {
    description: "Spoken-word cleanup: high-pass, hum + noise reduction, de-ess, gate, compression, leveler",
    role: "voice",
    track: {
      eq: { highpassHz: 80, bands: [{ frequencyHz: 3000, gainDb: 2, q: 1 }] },
      fx: [
        { type: "hum", frequencyHz: 50, harmonics: 3 },
        { type: "noiseReduction", reductionDb: 12, noiseFloorDb: -40 },
        { type: "deesser", intensity: 0.5, frequency: 0.5 },
        { type: "gate", thresholdDb: -50, ratio: 2 },
        { type: "leveler" },
      ],
      compressor: { enabled: true, thresholdDb: -20, ratio: 3, attackMs: 10, releaseMs: 120, makeupDb: 2 },
    },
  },
  podcast: {
    description: "Podcast delivery: -16 LUFS stereo master, -1 dBTP limiter, voice cleanup",
    role: "voice",
    track: {
      eq: { highpassHz: 80, bands: [] },
      fx: [{ type: "noiseReduction", reductionDb: 10, noiseFloorDb: -45 }, { type: "deesser" }],
      compressor: { enabled: true, thresholdDb: -18, ratio: 3, attackMs: 15, releaseMs: 150, makeupDb: 2 },
    },
    master: {
      loudnorm: { enabled: true, targetI: -16, targetTP: -1.5, targetLRA: 11 },
      limiter: { enabled: true, limitDb: -1 },
    },
  },
  "hospital-reel": {
    description: "Social reel: voice cleanup, loud -14 LUFS master with a hard limiter",
    role: "voice",
    track: {
      eq: { highpassHz: 90, bands: [{ frequencyHz: 4000, gainDb: 2, q: 1 }] },
      fx: [{ type: "noiseReduction", reductionDb: 12, noiseFloorDb: -40 }, { type: "deesser" }],
      compressor: { enabled: true, thresholdDb: -20, ratio: 3.5, attackMs: 10, releaseMs: 120, makeupDb: 3 },
    },
    master: {
      loudnorm: { enabled: true, targetI: -14, targetTP: -1.0, targetLRA: 9 },
      limiter: { enabled: true, limitDb: -1 },
    },
  },
  "music-bed": {
    description: "Background music under voice: quieter, band-limited, softly compressed",
    role: "music",
    track: {
      gainDb: -12,
      eq: { highpassHz: 60, lowpassHz: 14000, bands: [{ frequencyHz: 2500, gainDb: -3, q: 0.8 }] },
      compressor: { enabled: true, thresholdDb: -24, ratio: 2, attackMs: 30, releaseMs: 250, makeupDb: 0 },
    },
  },
  "telephone": {
    description: "Telephone / radio effect: narrow band 300–3400 Hz with light compression",
    track: {
      eq: { highpassHz: 300, lowpassHz: 3400, bands: [] },
      compressor: { enabled: true, thresholdDb: -22, ratio: 4, attackMs: 5, releaseMs: 80, makeupDb: 3 },
    },
  },
};

function isObj(v: unknown): v is Json {
  return typeof v === "object" && v !== null && !Array.isArray(v);
}

/** Merge preset into target: objects deep-merge, `fx` arrays append (replacing same-type), scalars overwrite. */
function mergeInto(target: Json, patch: Json): Json {
  const out: Json = { ...target };
  for (const [k, v] of Object.entries(patch)) {
    if (k === "fx" && Array.isArray(v)) {
      const existing = Array.isArray(out.fx) ? (out.fx as Json[]) : [];
      const types = new Set((v as Json[]).map((f) => f.type));
      out.fx = [...existing.filter((f) => !types.has(f.type)), ...(v as Json[])];
    } else if (isObj(v) && isObj(out[k])) {
      out[k] = mergeInto(out[k] as Json, v);
    } else {
      out[k] = JSON.parse(JSON.stringify(v));
    }
  }
  return out;
}

export interface ApplyPresetResult {
  preset: string;
  appliedToTrack?: string;
  appliedToMaster: boolean;
}

export function applyPreset(projectDir: string, name: string, opts: { trackId?: string } = {}): ApplyPresetResult {
  const preset = PRESETS[name];
  if (!preset) {
    throw new Error(`Unknown preset "${name}". Available: ${Object.keys(PRESETS).join(", ")}`);
  }
  const config = loadProjectConfig(projectDir);
  const entry = path.join(projectDir, config.entry);
  const raw = JSON.parse(fs.readFileSync(entry, "utf-8")) as Json;
  const tracks = (Array.isArray(raw.tracks) ? raw.tracks : []) as Json[];

  let appliedToTrack: string | undefined;
  if (preset.track) {
    let target: Json | undefined;
    if (opts.trackId) {
      target = tracks.find((t) => t.id === opts.trackId);
      if (!target) throw new Error(`Track "${opts.trackId}" not found in ${config.entry}`);
    } else if (preset.role) {
      target = tracks.find((t) => (t.role ?? "music") === preset.role);
      if (!target) {
        throw new Error(`Preset "${name}" targets a "${preset.role}" track; none found. Use --track <id>.`);
      }
    } else {
      throw new Error(`Preset "${name}" needs --track <id>.`);
    }
    const merged = mergeInto(target, preset.track);
    tracks[tracks.indexOf(target)] = merged;
    appliedToTrack = String(merged.id);
  }
  if (preset.master) {
    raw.master = mergeInto(isObj(raw.master) ? raw.master : {}, preset.master);
  }
  raw.tracks = tracks;

  MixSchema.parse(raw); // refuse to write an invalid project
  const tmp = `${entry}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(raw, null, 2));
  fs.renameSync(tmp, entry);
  return { preset: name, appliedToTrack, appliedToMaster: Boolean(preset.master) };
}
