import { z } from "zod";

export const EqBandSchema = z.object({
  frequencyHz: z.number().positive().max(24000),
  gainDb: z.number().min(-24).max(24),
  q: z.number().positive().max(20).default(1.0),
});

export const EqSchema = z.object({
  highpassHz: z.number().positive().max(20000).optional(),
  lowpassHz: z.number().positive().max(24000).optional(),
  bands: z.array(EqBandSchema).default([]),
});

export const CompressorSchema = z.object({
  enabled: z.boolean().default(true),
  thresholdDb: z.number().min(-60).max(0).default(-18),
  ratio: z.number().min(1).max(20).default(3),
  attackMs: z.number().min(0.01).max(2000).default(10),
  releaseMs: z.number().min(1).max(9000).default(120),
  makeupDb: z.number().min(0).max(24).default(0),
});

export const DuckSchema = z.object({
  byTrack: z.string().min(1),
  thresholdDb: z.number().min(-60).max(0).default(-28),
  ratio: z.number().min(1).max(20).default(6),
  attackMs: z.number().min(0.01).max(2000).default(40),
  releaseMs: z.number().min(1).max(9000).default(350),
  makeupDb: z.number().min(0).max(24).default(0),
});

export const FadeCurveSchema = z.enum([
  "tri", "qsin", "hsin", "esin", "log", "ipar", "qua", "cub", "squ", "cbr", "par", "exp", "iqsin", "ihsin", "dese", "desi",
]);

/** Linear-interpolated automation point; `t` in seconds, `value` in dB (gain) or -1..1 (pan). */
export const KeyframeSchema = z.object({
  t: z.number().min(0),
  value: z.number(),
});

export const AutomationSchema = z.object({
  gainDb: z.array(KeyframeSchema).min(1).optional(),
  pan: z.array(KeyframeSchema).min(1).optional(),
});

export const FxSchema = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("reverb"),
    /** 0..0.95 tail length */
    decay: z.number().min(0).max(0.95).default(0.5),
    /** base reflection spacing, ms */
    sizeMs: z.number().min(5).max(500).default(60),
    /** wet level 0..1 */
    mix: z.number().min(0).max(1).default(0.3),
  }),
  z.object({
    type: z.literal("delay"),
    delayMs: z.number().min(1).max(5000).default(350),
    feedback: z.number().min(0).max(0.95).default(0.35),
    mix: z.number().min(0).max(1).default(0.5),
  }),
  z.object({
    type: z.literal("chorus"),
    depth: z.number().min(0.1).max(8).default(2),
    speedHz: z.number().min(0.1).max(5).default(0.5),
  }),
  z.object({
    type: z.literal("flanger"),
    delayMs: z.number().min(0).max(30).default(3),
    depth: z.number().min(0).max(10).default(2),
    speedHz: z.number().min(0.1).max(10).default(0.5),
  }),
  z.object({
    type: z.literal("phaser"),
    speedHz: z.number().min(0.1).max(2).default(0.5),
    decay: z.number().min(0).max(0.99).default(0.4),
  }),
  z.object({
    type: z.literal("pitch"),
    /** -12..12, independent of clip speed */
    semitones: z.number().min(-12).max(12),
  }),
  z.object({
    type: z.literal("noiseReduction"),
    reductionDb: z.number().min(0.01).max(97).default(12),
    noiseFloorDb: z.number().min(-80).max(-20).default(-40),
  }),
  z.object({
    type: z.literal("rnndn"),
    /** Local RNNoise model file (.rnnn), relative to the project dir. Models: github.com/GregorR/rnnoise-models */
    model: z.string().min(1),
    /** 0..1 wet/dry (negative values are not used) */
    mix: z.number().min(0).max(1).default(1),
  }),
  z.object({
    type: z.literal("deesser"),
    intensity: z.number().min(0).max(1).default(0.5),
    /** 0..1 normalised centre frequency (ffmpeg `f`) */
    frequency: z.number().min(0).max(1).default(0.5),
  }),
  z.object({ type: z.literal("declick") }),
  z.object({ type: z.literal("declip") }),
  z.object({
    type: z.literal("hum"),
    frequencyHz: z.union([z.literal(50), z.literal(60)]).default(50),
    harmonics: z.number().int().min(1).max(8).default(3),
    q: z.number().min(1).max(100).default(30),
  }),
  z.object({
    type: z.literal("gate"),
    thresholdDb: z.number().min(-90).max(0).default(-45),
    ratio: z.number().min(1).max(9000).default(2),
    attackMs: z.number().min(0.01).max(9000).default(20),
    releaseMs: z.number().min(0.01).max(9000).default(250),
  }),
  z.object({
    type: z.literal("limiter"),
    limitDb: z.number().min(-24).max(0).default(-3),
  }),
  /** Speech/volume leveler (dynamic normalization) */
  z.object({
    type: z.literal("leveler"),
    frameMs: z.number().min(10).max(8000).default(150),
    gaussSize: z.number().int().min(3).max(301).default(15),
  }),
]);

export const ClipSchema = z.object({
  id: z.string().min(1),
  src: z.string().min(1),
  start: z.number().min(0).default(0),
  in: z.number().min(0).default(0),
  duration: z.number().positive().optional(),
  gainDb: z.number().min(-60).max(24).default(0),
  fadeIn: z.number().min(0).default(0),
  fadeOut: z.number().min(0).default(0),
  loop: z.boolean().default(false),
  speed: z.number().min(0.25).max(4.0).default(1),
  pan: z.number().min(-1).max(1).default(0),
  eq: EqSchema.optional(),
  fx: z.array(FxSchema).default([]),
  fadeInCurve: FadeCurveSchema.default("tri"),
  fadeOutCurve: FadeCurveSchema.default("tri"),
  /** Equal-power crossfade (s) into this clip from the previous clip on the track; place this clip `crossfade` s before the previous clip ends. */
  crossfade: z.number().min(0).default(0),
  reverse: z.boolean().default(false),
  /** Peak-normalise the source to this dBFS before clip gain (measured over the whole source file) */
  normalizePeakDb: z.number().min(-60).max(0).optional(),
  /** Remove DC offset (10 Hz high-pass) */
  removeDc: z.boolean().default(false),
  /** Clip-relative gain automation (keyframe t in seconds from clip start) */
  automation: z.object({ gainDb: z.array(KeyframeSchema).min(1).optional() }).optional(),
});

export const TrackSchema = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  role: z.enum(["voice", "music", "sfx", "ambience", "bus"]).default("music"),
  gainDb: z.number().min(-60).max(24).default(0),
  pan: z.number().min(-1).max(1).default(0),
  mute: z.boolean().default(false),
  solo: z.boolean().default(false),
  eq: EqSchema.optional(),
  compressor: CompressorSchema.optional(),
  /** One or several sidechain sources */
  duck: z.union([DuckSchema, z.array(DuckSchema).min(1)]).optional(),
  fx: z.array(FxSchema).default([]),
  /** Track-level automation; keyframe t is mix timeline time */
  automation: AutomationSchema.optional(),
  /** Route this track into a bus track (omit = master) */
  output: z.string().min(1).optional(),
  clips: z.array(ClipSchema).default([]),
});

export const LoudnormSchema = z.object({
  enabled: z.boolean().default(true),
  targetI: z.number().min(-70).max(-5).default(-16),
  targetTP: z.number().min(-9).max(0).default(-1.5),
  targetLRA: z.number().min(1).max(20).default(11),
});

export const LimiterSchema = z.object({
  enabled: z.boolean().default(true),
  limitDb: z.number().min(-24).max(0).default(-1),
});

export const MasterSchema = z.object({
  gainDb: z.number().min(-60).max(24).default(0),
  eq: EqSchema.optional(),
  compressor: CompressorSchema.optional(),
  fx: z.array(FxSchema).default([]),
  loudnorm: LoudnormSchema.optional(),
  limiter: LimiterSchema.optional(),
});

/** Marker (point) or region (`end` set), seconds on the mix timeline. */
export const MarkerSchema = z.object({
  id: z.string().min(1).optional(),
  t: z.number().min(0),
  end: z.number().min(0).optional(),
  label: z.string().default(""),
});

export const MixSchema = z.object({
  version: z.string().default("1.0"),
  duration: z.number().positive().optional(),
  sampleRate: z.number().int().min(8000).max(192000).default(48000),
  channels: z.union([z.literal(1), z.literal(2)]).default(2),
  master: MasterSchema.prefault({ gainDb: 0 }),
  tracks: z.array(TrackSchema).default([]),
  markers: z.array(MarkerSchema).default([]),
});

export const ProjectConfigSchema = z.object({
  name: z.string().min(1),
  version: z.string().default("1.0.0"),
  entry: z.string().default("mix.json"),
  sampleRate: z.number().int().min(8000).max(192000).default(48000),
  channels: z.union([z.literal(1), z.literal(2)]).default(2),
  /** Default tags written on export (title, artist, album, date, genre, comment ...) */
  metadata: z.record(z.string(), z.string()).optional(),
});

export type MarkerConfig = z.infer<typeof MarkerSchema>;
export type FxConfig = z.infer<typeof FxSchema>;
export type Keyframe = z.infer<typeof KeyframeSchema>;
export type EqBand = z.infer<typeof EqBandSchema>;
export type EqConfig = z.infer<typeof EqSchema>;
export type CompressorConfig = z.infer<typeof CompressorSchema>;
export type DuckConfig = z.infer<typeof DuckSchema>;
export type ClipConfig = z.infer<typeof ClipSchema>;
export type TrackConfig = z.infer<typeof TrackSchema>;
export type MasterConfig = z.infer<typeof MasterSchema>;
export type MixConfig = z.infer<typeof MixSchema>;
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;

/** Normalise `duck` (object | array | undefined) to an array. */
export function duckList(track: Pick<TrackConfig, "duck">): DuckConfig[] {
  if (!track.duck) return [];
  return Array.isArray(track.duck) ? track.duck : [track.duck];
}
