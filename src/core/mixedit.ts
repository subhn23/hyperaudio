import fs from "node:fs";
import path from "node:path";
import { checkProject, loadProjectConfig } from "./project.js";
import { MixSchema } from "./schema.js";

type Json = Record<string, unknown>;

const isObj = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

/** RFC 7386 JSON merge patch: objects merge, `null` deletes a key, everything else replaces. */
export function mergePatch(target: unknown, patch: unknown): unknown {
  if (!isObj(patch)) return patch;
  const out: Json = isObj(target) ? { ...target } : {};
  for (const [k, v] of Object.entries(patch)) {
    if (v === null) delete out[k];
    else out[k] = mergePatch(out[k], v);
  }
  return out;
}

export interface RawMix {
  entryPath: string;
  raw: Json;
}

export function readRawMix(projectDir: string): RawMix {
  const config = loadProjectConfig(projectDir);
  const entryPath = path.join(projectDir, config.entry);
  if (!fs.existsSync(entryPath)) throw new Error(`Missing mix entry file: ${config.entry}`);
  return { entryPath, raw: JSON.parse(fs.readFileSync(entryPath, "utf-8")) as Json };
}

/** Validate against the schema, then write atomically. Throws (and writes nothing) if invalid. */
export function writeRawMix(projectDir: string, raw: Json): void {
  MixSchema.parse(raw);
  const { entryPath } = readRawMix(projectDir);
  const tmp = `${entryPath}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(raw, null, 2));
  fs.renameSync(tmp, entryPath);
}

function tracksOf(raw: Json): Json[] {
  if (!Array.isArray(raw.tracks)) raw.tracks = [];
  return raw.tracks as Json[];
}

function findTrack(raw: Json, id: string): Json {
  const t = tracksOf(raw).find((x) => x.id === id);
  if (!t) throw new Error(`Track "${id}" not found.`);
  return t;
}

function findClip(raw: Json, clipId: string): { track: Json; clip: Json; index: number } {
  for (const track of tracksOf(raw)) {
    const clips = (Array.isArray(track.clips) ? track.clips : []) as Json[];
    const index = clips.findIndex((c) => c.id === clipId);
    if (index >= 0) return { track, clip: clips[index], index };
  }
  throw new Error(`Clip "${clipId}" not found.`);
}

function uniqueId(base: string, taken: Set<string>): string {
  if (!taken.has(base)) return base;
  let i = 2;
  while (taken.has(`${base}-${i}`)) i++;
  return `${base}-${i}`;
}

function allClipIds(raw: Json): Set<string> {
  const ids = new Set<string>();
  for (const t of tracksOf(raw)) for (const c of (t.clips ?? []) as Json[]) ids.add(String(c.id));
  return ids;
}

function checkLocalSrc(projectDir: string, src: unknown): void {
  if (typeof src !== "string" || !src) throw new Error("Clip needs a `src`.");
  if (/^(?:https?:)?\/\//i.test(src.trim())) throw new Error("External network audio URLs are not allowed.");
  const abs = path.resolve(projectDir, src);
  if (!fs.existsSync(abs)) throw new Error(`Audio file not found: ${src}`);
}

export function addTrack(projectDir: string, track: Json): Json {
  const { raw } = readRawMix(projectDir);
  const tracks = tracksOf(raw);
  const id = String(track.id ?? `track-${tracks.length + 1}`);
  if (tracks.some((t) => t.id === id)) throw new Error(`Track "${id}" already exists.`);
  const t = { ...track, id };
  tracks.push(t);
  writeRawMix(projectDir, raw);
  return t;
}

export function setTrack(projectDir: string, id: string, patch: Json): Json {
  const { raw } = readRawMix(projectDir);
  const tracks = tracksOf(raw);
  const existing = findTrack(raw, id);
  if (patch.id !== undefined && patch.id !== id) throw new Error("Track id cannot be changed.");
  const merged = mergePatch(existing, patch) as Json;
  tracks[tracks.indexOf(existing)] = merged;
  writeRawMix(projectDir, raw);
  return merged;
}

export function removeTrack(projectDir: string, id: string): void {
  const { raw } = readRawMix(projectDir);
  const tracks = tracksOf(raw);
  const target = findTrack(raw, id);
  const refs = tracks.filter(
    (t) =>
      t.output === id ||
      (Array.isArray(t.duck) ? t.duck : t.duck ? [t.duck] : []).some((d) => (d as Json).byTrack === id)
  );
  if (refs.length) {
    throw new Error(`Track "${id}" is referenced by: ${refs.map((t) => t.id).join(", ")} (output/duck). Update them first.`);
  }
  tracks.splice(tracks.indexOf(target), 1);
  writeRawMix(projectDir, raw);
}

export function setMaster(projectDir: string, patch: Json): Json {
  const { raw } = readRawMix(projectDir);
  raw.master = mergePatch(raw.master ?? {}, patch);
  writeRawMix(projectDir, raw);
  return raw.master as Json;
}

export function setMixProps(projectDir: string, patch: Json): void {
  const { raw } = readRawMix(projectDir);
  if ("tracks" in patch) throw new Error("Use track tools to edit tracks.");
  writeRawMix(projectDir, mergePatch(raw, patch) as Json);
}

export function addClip(projectDir: string, trackId: string, clip: Json): Json {
  const { raw } = readRawMix(projectDir);
  checkLocalSrc(projectDir, clip.src);
  const track = findTrack(raw, trackId);
  if (!Array.isArray(track.clips)) track.clips = [];
  const base = clip.id ? String(clip.id) : path.basename(String(clip.src), path.extname(String(clip.src)));
  const id = uniqueId(base, allClipIds(raw));
  if (clip.id && id !== clip.id) throw new Error(`Clip id "${clip.id}" already exists.`);
  const c = { ...clip, id };
  (track.clips as Json[]).push(c);
  writeRawMix(projectDir, raw);
  return c;
}

export function updateClip(projectDir: string, clipId: string, patch: Json): Json {
  const { raw } = readRawMix(projectDir);
  const { track, clip, index } = findClip(raw, clipId);
  if (patch.id !== undefined && patch.id !== clipId) throw new Error("Clip id cannot be changed.");
  if (patch.src !== undefined) checkLocalSrc(projectDir, patch.src);
  const merged = mergePatch(clip, patch) as Json;
  (track.clips as Json[])[index] = merged;
  writeRawMix(projectDir, raw);
  return merged;
}

export function removeClip(projectDir: string, clipId: string): void {
  const { raw } = readRawMix(projectDir);
  const { track, index } = findClip(raw, clipId);
  (track.clips as Json[]).splice(index, 1);
  writeRawMix(projectDir, raw);
}

/** Move a clip to another track and/or time. */
export function moveClip(projectDir: string, clipId: string, opts: { start?: number; trackId?: string }): Json {
  const { raw } = readRawMix(projectDir);
  const { track, clip, index } = findClip(raw, clipId);
  if (opts.start !== undefined) {
    if (opts.start < 0) throw new Error("start must be >= 0");
    clip.start = opts.start;
  }
  if (opts.trackId && opts.trackId !== track.id) {
    const dest = findTrack(raw, opts.trackId);
    (track.clips as Json[]).splice(index, 1);
    if (!Array.isArray(dest.clips)) dest.clips = [];
    (dest.clips as Json[]).push(clip);
  }
  writeRawMix(projectDir, raw);
  return clip;
}

export function duplicateClip(projectDir: string, clipId: string, start?: number): Json {
  const { raw } = readRawMix(projectDir);
  const { track, clip } = findClip(raw, clipId);
  const copy: Json = JSON.parse(JSON.stringify(clip));
  copy.id = uniqueId(`${clipId}-copy`, allClipIds(raw));
  if (start !== undefined) copy.start = start;
  else copy.start = Number(clip.start ?? 0) + 0.25;
  (track.clips as Json[]).push(copy);
  writeRawMix(projectDir, raw);
  return copy;
}

/** Split a clip at a mix-timeline time. Returns the two resulting clip ids. */
export async function splitClip(projectDir: string, clipId: string, at: number): Promise<{ left: string; right: string }> {
  const check = await checkProject(projectDir);
  const resolved = check.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
  if (!resolved) throw new Error(`Clip "${clipId}" not found (or has errors).`);
  if (resolved.loop) throw new Error("Cannot split a looping clip; disable loop first.");
  const rel = at - resolved.start;
  if (rel <= 0.01 || rel >= resolved.duration - 0.01) {
    throw new Error(`Split time ${at}s is outside clip "${clipId}" (${resolved.start}s–${(resolved.start + resolved.duration).toFixed(3)}s).`);
  }
  const { raw } = readRawMix(projectDir);
  const { track, clip, index } = findClip(raw, clipId);
  const right: Json = JSON.parse(JSON.stringify(clip));
  const rightId = uniqueId(`${clipId}-b`, allClipIds(raw));
  const speed = Number(clip.speed ?? 1);
  // Left half: keep fadeIn / own start; drop fadeOut
  clip.duration = Number(rel.toFixed(4));
  delete clip.fadeOut;
  // Right half: starts at the split, source offset advanced; drop fadeIn / crossfade
  right.id = rightId;
  right.start = Number(at.toFixed(4));
  right.in = Number((Number(clip.in ?? 0) + rel * speed).toFixed(4));
  right.duration = Number((resolved.duration - rel).toFixed(4));
  delete right.fadeIn;
  delete right.crossfade;
  delete right.automation;
  (track.clips as Json[]).splice(index + 1, 0, right);
  writeRawMix(projectDir, raw);
  return { left: clipId, right: rightId };
}

export function addMarker(projectDir: string, marker: Json): Json {
  const { raw } = readRawMix(projectDir);
  if (!Array.isArray(raw.markers)) raw.markers = [];
  const markers = raw.markers as Json[];
  const taken = new Set(markers.map((m) => String(m.id)));
  const m = { ...marker, id: uniqueId(String(marker.id ?? `marker-${markers.length + 1}`), taken) };
  markers.push(m);
  writeRawMix(projectDir, raw);
  return m;
}

export function removeMarker(projectDir: string, id: string): void {
  const { raw } = readRawMix(projectDir);
  const markers = (Array.isArray(raw.markers) ? raw.markers : []) as Json[];
  const i = markers.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`Marker "${id}" not found.`);
  markers.splice(i, 1);
  raw.markers = markers;
  writeRawMix(projectDir, raw);
}

export function updateMarker(projectDir: string, id: string, patch: Json): Json {
  const { raw } = readRawMix(projectDir);
  const markers = (Array.isArray(raw.markers) ? raw.markers : []) as Json[];
  const i = markers.findIndex((m) => m.id === id);
  if (i < 0) throw new Error(`Marker "${id}" not found.`);
  markers[i] = mergePatch(markers[i], patch) as Json;
  raw.markers = markers;
  writeRawMix(projectDir, raw);
  return markers[i];
}
