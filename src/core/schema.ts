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
  speed: z.number().min(0.5).max(2.0).default(1),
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
  duck: DuckSchema.optional(),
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
  loudnorm: LoudnormSchema.optional(),
  limiter: LimiterSchema.optional(),
});

export const MixSchema = z.object({
  version: z.string().default("1.0"),
  duration: z.number().positive().optional(),
  sampleRate: z.number().int().min(8000).max(192000).default(48000),
  channels: z.union([z.literal(1), z.literal(2)]).default(2),
  master: MasterSchema.default({ gainDb: 0 }),
  tracks: z.array(TrackSchema).default([]),
});

export const ProjectConfigSchema = z.object({
  name: z.string().min(1),
  version: z.string().default("1.0.0"),
  entry: z.string().default("mix.json"),
  sampleRate: z.number().int().min(8000).max(192000).default(48000),
  channels: z.union([z.literal(1), z.literal(2)]).default(2),
});

export type EqBand = z.infer<typeof EqBandSchema>;
export type EqConfig = z.infer<typeof EqSchema>;
export type CompressorConfig = z.infer<typeof CompressorSchema>;
export type DuckConfig = z.infer<typeof DuckSchema>;
export type ClipConfig = z.infer<typeof ClipSchema>;
export type TrackConfig = z.infer<typeof TrackSchema>;
export type MasterConfig = z.infer<typeof MasterSchema>;
export type MixConfig = z.infer<typeof MixSchema>;
export type ProjectConfig = z.infer<typeof ProjectConfigSchema>;
