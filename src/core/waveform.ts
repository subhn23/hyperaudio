import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { checkProject, loadMixConfig, type ResolvedTrack } from "./project.js";
import type { MarkerConfig } from "./schema.js";

export interface PeakData {
  bins: number;
  peaks: number[]; // normalized 0..1 peak amplitude per bin
}

export async function extractAudioPeaks(
  filePath: string,
  opts: { startSec?: number; durationSec?: number; bins?: number } = {}
): Promise<PeakData> {
  const bins = Math.max(8, Math.min(4000, opts.bins ?? 200));
  const args = ["-v", "error"];
  if (opts.startSec && opts.startSec > 0) {
    args.push("-ss", opts.startSec.toFixed(4));
  }
  if (opts.durationSec && opts.durationSec > 0) {
    args.push("-t", opts.durationSec.toFixed(4));
  }
  // Downsample to 2000 Hz mono f32le for fast peak computation
  args.push("-i", path.resolve(filePath), "-ac", "1", "-ar", "2000", "-f", "f32le", "pipe:1");

  const pcmBuf = await new Promise<Buffer>((resolve, reject) => {
    const child = spawn("ffmpeg", args, { stdio: ["ignore", "pipe", "pipe"] });
    const chunks: Buffer[] = [];
    let errText = "";
    child.stdout.on("data", (d: Buffer) => chunks.push(d));
    child.stderr.on("data", (d: Buffer) => {
      errText += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) {
        reject(new Error(`FFmpeg peak extraction failed (${code}): ${errText}`));
      } else {
        resolve(Buffer.concat(chunks));
      }
    });
  });

  const sampleCount = Math.floor(pcmBuf.length / 4);
  const peaks = new Array<number>(bins).fill(0);
  if (sampleCount === 0) {
    return { bins, peaks };
  }

  for (let b = 0; b < bins; b++) {
    const startIdx = Math.floor((b * sampleCount) / bins);
    const endIdx = Math.max(startIdx + 1, Math.floor(((b + 1) * sampleCount) / bins));
    let maxAbs = 0;
    for (let i = startIdx; i < endIdx && i < sampleCount; i++) {
      const val = Math.abs(pcmBuf.readFloatLE(i * 4));
      if (val > maxAbs) maxAbs = val;
    }
    peaks[b] = Math.min(1, maxAbs);
  }

  return { bins, peaks };
}

/** Envelope resolution used by the Studio: peaks per second of audio. */
export const ENVELOPE_RATE = 100;

/** Decode a whole file once into a fixed-rate peak envelope (streamed, so memory stays small). */
export function extractPeakEnvelope(filePath: string): Promise<Float32Array> {
  const sampleRate = 4000;
  const window = sampleRate / ENVELOPE_RATE;
  return new Promise((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-v", "error", "-i", path.resolve(filePath), "-ac", "1", "-ar", String(sampleRate), "-f", "f32le", "pipe:1"],
      { stdio: ["ignore", "pipe", "pipe"] }
    );
    const peaks: number[] = [];
    let carry: Buffer = Buffer.alloc(0);
    let max = 0;
    let n = 0;
    let errText = "";
    child.stdout.on("data", (d: Buffer) => {
      const buf = carry.length ? Buffer.concat([carry, d]) : d;
      const usable = buf.length - (buf.length % 4);
      for (let i = 0; i < usable; i += 4) {
        const v = Math.abs(buf.readFloatLE(i));
        if (v > max) max = v;
        if (++n === window) {
          peaks.push(Math.min(1, max));
          max = 0;
          n = 0;
        }
      }
      carry = buf.subarray(usable);
    });
    child.stderr.on("data", (d: Buffer) => {
      errText += d.toString();
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`FFmpeg peak extraction failed (${code}): ${errText}`));
      if (n > 0) peaks.push(Math.min(1, max));
      resolve(Float32Array.from(peaks));
    });
  });
}

/** Reduce the part of an envelope starting at `startSec` into `bins` peaks. */
export function slicePeakEnvelope(env: Float32Array, startSec: number, durationSec: number, bins: number): number[] {
  const count = Math.max(8, Math.min(4000, bins || 200));
  const first = Math.max(0, startSec) * ENVELOPE_RATE;
  const span = durationSec > 0 ? durationSec * ENVELOPE_RATE : Math.max(0, env.length - first);
  return Array.from({ length: count }, (_, b) => {
    const from = Math.floor(first + (b * span) / count);
    const to = Math.max(from + 1, Math.floor(first + ((b + 1) * span) / count));
    let max = 0;
    for (let i = from; i < to && i < env.length; i++) if (env[i] > max) max = env[i];
    return max;
  });
}

const ROLE_COLORS: Record<string, [number, number, number]> = {
  voice: [56, 189, 248],
  music: [45, 212, 191],
  sfx: [245, 158, 11],
  ambience: [167, 139, 250],
  bus: [148, 163, 184],
};

// Minimal 5x7 uppercase/symbol bitmap glyphs for crisp dependency-free PNG labels
const FONT_5X7: Record<string, string[]> = {
  A: ["01110", "10001", "10001", "11111", "10001", "10001", "10001"],
  B: ["11110", "10001", "10001", "11110", "10001", "10001", "11110"],
  C: ["01110", "10001", "10000", "10000", "10000", "10001", "01110"],
  D: ["11110", "10001", "10001", "10001", "10001", "10001", "11110"],
  E: ["11111", "10000", "10000", "11110", "10000", "10000", "11111"],
  F: ["11111", "10000", "10000", "11110", "10000", "10000", "10000"],
  G: ["01110", "10001", "10000", "10111", "10001", "10001", "01110"],
  H: ["10001", "10001", "10001", "11111", "10001", "10001", "10001"],
  I: ["01110", "00100", "00100", "00100", "00100", "00100", "01110"],
  J: ["00111", "00010", "00010", "00010", "10010", "10010", "01100"],
  K: ["10001", "10010", "10100", "11000", "10100", "10010", "10001"],
  L: ["10000", "10000", "10000", "10000", "10000", "10000", "11111"],
  M: ["10001", "11011", "10101", "10101", "10001", "10001", "10001"],
  N: ["10001", "11001", "10101", "10011", "10001", "10001", "10001"],
  O: ["01110", "10001", "10001", "10001", "10001", "10001", "01110"],
  P: ["11110", "10001", "10001", "11110", "10000", "10000", "10000"],
  Q: ["01110", "10001", "10001", "10001", "10101", "10010", "01101"],
  R: ["11110", "10001", "10001", "11110", "10100", "10010", "10001"],
  S: ["01111", "10000", "10000", "01110", "00001", "00001", "11110"],
  T: ["11111", "00100", "00100", "00100", "00100", "00100", "00100"],
  U: ["10001", "10001", "10001", "10001", "10001", "10001", "01110"],
  V: ["10001", "10001", "10001", "10001", "10001", "01010", "00100"],
  W: ["10001", "10001", "10001", "10101", "10101", "11011", "10001"],
  X: ["10001", "10001", "01010", "00100", "01010", "10001", "10001"],
  Y: ["10001", "10001", "01010", "00100", "00100", "00100", "00100"],
  Z: ["11111", "00001", "00010", "00100", "01000", "10000", "11111"],
  "0": ["01110", "10011", "10101", "10101", "11001", "10001", "01110"],
  "1": ["00100", "01100", "00100", "00100", "00100", "00100", "01110"],
  "2": ["01110", "10001", "00001", "00110", "01000", "10000", "11111"],
  "3": ["11110", "00001", "00001", "01110", "00001", "00001", "11110"],
  "4": ["00010", "00110", "01010", "10010", "11111", "00010", "00010"],
  "5": ["11111", "10000", "11110", "00001", "00001", "10001", "01110"],
  "6": ["01110", "10000", "10000", "11110", "10001", "10001", "01110"],
  "7": ["11111", "00001", "00010", "00100", "01000", "01000", "01000"],
  "8": ["01110", "10001", "10001", "01110", "10001", "10001", "01110"],
  "9": ["01110", "10001", "10001", "01111", "00001", "00001", "01110"],
  "-": ["00000", "00000", "00000", "11111", "00000", "00000", "00000"],
  "_": ["00000", "00000", "00000", "00000", "00000", "00000", "11111"],
  ":": ["00000", "00100", "00100", "00000", "00100", "00100", "00000"],
  ".": ["00000", "00000", "00000", "00000", "00000", "00100", "00100"],
  " ": ["00000", "00000", "00000", "00000", "00000", "00000", "00000"],
};

class Canvas2D {
  readonly width: number;
  readonly height: number;
  readonly data: Buffer;

  constructor(width: number, height: number, bg: [number, number, number, number]) {
    this.width = width;
    this.height = height;
    this.data = Buffer.alloc(width * height * 4);
    for (let i = 0; i < width * height; i++) {
      const off = i * 4;
      this.data[off] = bg[0];
      this.data[off + 1] = bg[1];
      this.data[off + 2] = bg[2];
      this.data[off + 3] = bg[3];
    }
  }

  blendPixel(x: number, y: number, r: number, g: number, b: number, a = 255): void {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || ix >= this.width || iy < 0 || iy >= this.height) return;
    const off = (iy * this.width + ix) * 4;
    if (a >= 255) {
      this.data[off] = r;
      this.data[off + 1] = g;
      this.data[off + 2] = b;
      this.data[off + 3] = 255;
      return;
    }
    const alpha = a / 255;
    const inv = 1 - alpha;
    this.data[off] = Math.round(r * alpha + this.data[off] * inv);
    this.data[off + 1] = Math.round(g * alpha + this.data[off + 1] * inv);
    this.data[off + 2] = Math.round(b * alpha + this.data[off + 2] * inv);
    this.data[off + 3] = 255;
  }

  fillRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255): void {
    const x0 = Math.max(0, Math.floor(x));
    const y0 = Math.max(0, Math.floor(y));
    const x1 = Math.min(this.width, Math.ceil(x + w));
    const y1 = Math.min(this.height, Math.ceil(y + h));
    for (let py = y0; py < y1; py++) {
      for (let px = x0; px < x1; px++) {
        this.blendPixel(px, py, r, g, b, a);
      }
    }
  }

  strokeRect(x: number, y: number, w: number, h: number, r: number, g: number, b: number, a = 255): void {
    this.fillRect(x, y, w, 1, r, g, b, a);
    this.fillRect(x, y + h - 1, w, 1, r, g, b, a);
    this.fillRect(x, y, 1, h, r, g, b, a);
    this.fillRect(x + w - 1, y, 1, h, r, g, b, a);
  }

  drawText(text: string, x: number, y: number, scale: number, r: number, g: number, b: number): void {
    const upper = text.toUpperCase();
    let cx = x;
    for (const ch of upper) {
      const glyph = FONT_5X7[ch] ?? FONT_5X7[" "];
      for (let gy = 0; gy < 7; gy++) {
        for (let gx = 0; gx < 5; gx++) {
          if (glyph[gy][gx] === "1") {
            this.fillRect(cx + gx * scale, y + gy * scale, scale, scale, r, g, b, 255);
          }
        }
      }
      cx += 6 * scale;
    }
  }

  toPng(): Buffer {
    const stride = this.width * 4 + 1;
    const raw = Buffer.alloc(stride * this.height);
    for (let y = 0; y < this.height; y++) {
      const rowOff = y * stride;
      raw[rowOff] = 0; // filter: none
      this.data.copy(raw, rowOff + 1, y * this.width * 4, (y + 1) * this.width * 4);
    }

    const ihdr = Buffer.alloc(13);
    ihdr.writeUInt32BE(this.width, 0);
    ihdr.writeUInt32BE(this.height, 4);
    ihdr[8] = 8; // bit depth
    ihdr[9] = 6; // RGBA
    ihdr[10] = 0;
    ihdr[11] = 0;
    ihdr[12] = 0;

    const idat = zlib.deflateSync(raw, { level: 6 });

    return Buffer.concat([
      Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
      pngChunk("IHDR", ihdr),
      pngChunk("IDAT", idat),
      pngChunk("IEND", Buffer.alloc(0)),
    ]);
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    t[n] = c >>> 0;
  }
  return t;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

export interface SnapshotOptions {
  projectDir: string;
  outPath: string;
  trackId?: string;
}

export async function renderWaveformSnapshot(opts: SnapshotOptions): Promise<string> {
  const check = await checkProject(opts.projectDir);
  if (!check.ok) {
    const errs = check.issues.filter((i) => i.level === "error").map((i) => i.message);
    throw new Error(`Project check failed:\n${errs.join("\n")}`);
  }

  const tracks: ResolvedTrack[] = opts.trackId
    ? check.tracks.filter((t) => t.id === opts.trackId)
    : check.tracks;

  if (tracks.length === 0) {
    throw new Error(opts.trackId ? `Track "${opts.trackId}" not found.` : "No tracks found.");
  }

  const totalDur = Math.max(0.5, check.duration);
  const width = 1400;
  const headerW = 210;
  const rulerH = 44;
  const laneH = 112;
  const timelineW = width - headerW - 24;
  const height = rulerH + tracks.length * laneH + 20;

  // Gather peaks for every clip
  const clipPeaks = new Map<string, number[]>();
  for (const track of tracks) {
    for (const clip of track.clips) {
      const clipPx = Math.max(24, Math.round((clip.duration / totalDur) * timelineW));
      const bins = Math.min(600, Math.max(20, Math.floor(clipPx / 2)));
      const data = await extractAudioPeaks(clip.absPath, {
        startSec: clip.in,
        durationSec: clip.duration * clip.speed,
        bins,
      });
      clipPeaks.set(clip.id, data.peaks);
    }
  }

  const outPath = path.resolve(opts.outPath);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  const markers: MarkerConfig[] = loadMixConfig(opts.projectDir).mix.markers;

  if (outPath.toLowerCase().endsWith(".svg")) {
    const svg = buildSvgSnapshot(tracks, clipPeaks, totalDur, width, height, headerW, rulerH, laneH, timelineW, markers);
    fs.writeFileSync(outPath, svg, "utf-8");
    return outPath;
  }

  const canvas = new Canvas2D(width, height, [15, 23, 42, 255]);

  // Ruler bar
  canvas.fillRect(0, 0, width, rulerH, 20, 29, 49, 255);
  canvas.fillRect(0, rulerH - 1, width, 1, 51, 65, 85, 255);
  canvas.drawText("HYPERAUDIO", 16, 15, 2, 148, 163, 184);

  const tickStep = totalDur <= 15 ? 1 : totalDur <= 60 ? 5 : totalDur <= 300 ? 15 : 60;
  for (let sec = 0; sec <= totalDur; sec += tickStep) {
    const x = headerW + Math.round((sec / totalDur) * timelineW);
    canvas.fillRect(x, rulerH - 12, 1, 12, 100, 116, 139, 255);
    canvas.fillRect(x, rulerH, 1, height - rulerH, 30, 41, 59, 140);
    canvas.drawText(`${sec}S`, x + 4, 12, 1, 148, 163, 184);
  }

  // Tracks
  tracks.forEach((track, ti) => {
    const y0 = rulerH + ti * laneH;
    canvas.fillRect(0, y0, headerW, laneH - 2, 22, 32, 54, 255);
    canvas.fillRect(headerW, y0, width - headerW, laneH - 2, 17, 24, 39, 255);
    canvas.fillRect(0, y0 + laneH - 2, width, 2, 30, 41, 59, 255);

    const [cr, cg, cb] = ROLE_COLORS[track.role] ?? ROLE_COLORS.music;
    canvas.fillRect(0, y0, 5, laneH - 2, cr, cg, cb, track.mute ? 80 : 255);
    canvas.drawText(track.id.slice(0, 14), 16, y0 + 18, 2, 226, 232, 240);
    const metaLabel = `${track.role} ${track.gainDb >= 0 ? "+" : ""}${track.gainDb}DB${track.mute ? " MUTE" : ""}`;
    canvas.drawText(metaLabel.slice(0, 26), 16, y0 + 44, 1, 148, 163, 184);

    // Center line
    const midY = y0 + Math.floor((laneH - 2) / 2);
    canvas.fillRect(headerW, midY, timelineW, 1, 51, 65, 85, 160);

    for (const clip of track.clips) {
      const cx = headerW + Math.round((clip.start / totalDur) * timelineW);
      const cw = Math.max(4, Math.round((clip.duration / totalDur) * timelineW));
      const cy = y0 + 10;
      const ch = laneH - 22;

      canvas.fillRect(cx, cy, cw, ch, cr, cg, cb, track.mute ? 28 : 48);
      canvas.strokeRect(cx, cy, cw, ch, cr, cg, cb, track.mute ? 90 : 200);

      const peaks = clipPeaks.get(clip.id) ?? [];
      if (peaks.length > 0) {
        const waveMid = cy + Math.floor(ch / 2);
        const maxHalfH = Math.floor(ch / 2) - 6;
        for (let px = 0; px < cw - 2; px++) {
          const binIdx = Math.min(peaks.length - 1, Math.floor((px / Math.max(1, cw - 2)) * peaks.length));
          const amp = peaks[binIdx];
          const barH = Math.max(1, Math.round(amp * maxHalfH));
          canvas.fillRect(cx + 1 + px, waveMid - barH, 1, barH * 2, cr, cg, cb, track.mute ? 90 : 220);
        }
      }

      if (cw > 60) {
        canvas.drawText(clip.id.slice(0, 16), cx + 6, cy + 5, 1, 248, 250, 252);
      }
    }
  });

  // Markers (points) and regions (shaded spans)
  for (const m of markers) {
    const x = headerW + Math.round((Math.min(m.t, totalDur) / totalDur) * timelineW);
    if (m.end !== undefined && m.end > m.t) {
      const x2 = headerW + Math.round((Math.min(m.end, totalDur) / totalDur) * timelineW);
      canvas.fillRect(x, rulerH, Math.max(1, x2 - x), height - rulerH, 250, 204, 21, 22);
      canvas.fillRect(x2, rulerH - 12, 1, height - rulerH + 12, 250, 204, 21, 200);
    }
    canvas.fillRect(x, rulerH - 12, 1, height - rulerH + 12, 250, 204, 21, 230);
    if (m.label) canvas.drawText(m.label.slice(0, 20), x + 4, rulerH - 24, 1, 250, 204, 21);
  }

  fs.writeFileSync(outPath, canvas.toPng());
  return outPath;
}

function escapeXml(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function buildSvgSnapshot(
  tracks: ResolvedTrack[],
  clipPeaks: Map<string, number[]>,
  totalDur: number,
  width: number,
  height: number,
  headerW: number,
  rulerH: number,
  laneH: number,
  timelineW: number,
  markers: MarkerConfig[] = []
): string {
  const parts: string[] = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<rect width="${width}" height="${height}" fill="#0f172a"/>`,
    `<rect width="${width}" height="${rulerH}" fill="#141d31"/>`,
    `<text x="16" y="27" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="13" font-weight="700">HYPERAUDIO TIMELINE</text>`,
  ];

  tracks.forEach((track, ti) => {
    const y0 = rulerH + ti * laneH;
    const [r, g, b] = ROLE_COLORS[track.role] ?? ROLE_COLORS.music;
    const color = `rgb(${r},${g},${b})`;
    parts.push(`<rect x="0" y="${y0}" width="${headerW}" height="${laneH - 2}" fill="#162036"/>`);
    parts.push(`<rect x="${headerW}" y="${y0}" width="${width - headerW}" height="${laneH - 2}" fill="#111827"/>`);
    parts.push(`<rect x="0" y="${y0}" width="5" height="${laneH - 2}" fill="${color}"/>`);
    parts.push(`<text x="16" y="${y0 + 36}" fill="#e2e8f0" font-family="system-ui,sans-serif" font-size="14" font-weight="600">${escapeXml(track.name)}</text>`);
    parts.push(`<text x="16" y="${y0 + 56}" fill="#94a3b8" font-family="system-ui,sans-serif" font-size="11">${escapeXml(track.role)} · ${track.gainDb} dB</text>`);

    for (const clip of track.clips) {
      const cx = headerW + (clip.start / totalDur) * timelineW;
      const cw = Math.max(4, (clip.duration / totalDur) * timelineW);
      const cy = y0 + 10;
      const ch = laneH - 22;
      parts.push(`<rect x="${cx.toFixed(1)}" y="${cy}" width="${cw.toFixed(1)}" height="${ch}" rx="6" fill="${color}" fill-opacity="0.18" stroke="${color}" stroke-opacity="0.8"/>`);
      const peaks = clipPeaks.get(clip.id) ?? [];
      const mid = cy + ch / 2;
      const maxH = ch / 2 - 8;
      peaks.forEach((amp, idx) => {
        const bx = cx + 2 + (idx / Math.max(1, peaks.length)) * (cw - 4);
        const bh = Math.max(1, amp * maxH);
        parts.push(`<line x1="${bx.toFixed(1)}" y1="${(mid - bh).toFixed(1)}" x2="${bx.toFixed(1)}" y2="${(mid + bh).toFixed(1)}" stroke="${color}" stroke-width="1.5"/>`);
      });
      parts.push(`<text x="${(cx + 8).toFixed(1)}" y="${cy + 18}" fill="#f8fafc" font-family="system-ui,sans-serif" font-size="11">${escapeXml(clip.id)}</text>`);
    }
  });

  for (const m of markers) {
    const x = headerW + (Math.min(m.t, totalDur) / totalDur) * timelineW;
    if (m.end !== undefined && m.end > m.t) {
      const x2 = headerW + (Math.min(m.end, totalDur) / totalDur) * timelineW;
      parts.push(`<rect x="${x.toFixed(1)}" y="${rulerH}" width="${Math.max(1, x2 - x).toFixed(1)}" height="${height - rulerH}" fill="#facc15" fill-opacity="0.09"/>`);
    }
    parts.push(`<line x1="${x.toFixed(1)}" y1="${rulerH - 12}" x2="${x.toFixed(1)}" y2="${height}" stroke="#facc15" stroke-opacity="0.9"/>`);
    if (m.label) parts.push(`<text x="${(x + 4).toFixed(1)}" y="${rulerH - 16}" fill="#facc15" font-family="system-ui,sans-serif" font-size="11">${escapeXml(m.label)}</text>`);
  }
  parts.push("</svg>");
  return parts.join("\n");
}
