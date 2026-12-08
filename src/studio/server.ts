import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import chokidar from "chokidar";
import { WebSocketServer } from "ws";
import { buildClipSourceChain, clipInputArgs } from "../core/dsp.js";
import * as edit from "../core/mixedit.js";
import { checkProject, loadMixConfig, loadProjectConfig, probeAudioFile } from "../core/project.js";
import { renderProject, sliceAudioFile } from "../core/renderer.js";
import { renderSpectrogram } from "../core/spectrogram.js";
import { extractPeakEnvelope, slicePeakEnvelope } from "../core/waveform.js";
import { getStudioHtml } from "./ui.js";

const execFileAsync = promisify(execFile);
const MAX_BODY = 4 * 1024 * 1024;
/** Loudness of the master preview is only measured up to this length (it needs another full pass). */
const LOUDNESS_MAX_SEC = 20 * 60;

const MIME_TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".flac": "audio/flac",
  ".ogg": "audio/ogg",
};

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  if (rel === "" || rel.startsWith("..") || path.isAbsolute(rel)) return false;
  // Resolve symlinks so a link inside the project cannot point outside it
  try {
    const real = fs.realpathSync(target);
    const realRoot = fs.realpathSync(root);
    const r = path.relative(realRoot, real);
    return r !== "" && !r.startsWith("..") && !path.isAbsolute(r);
  } catch {
    return true; // non-existent paths are rejected later by existsSync
  }
}

async function readJsonBody(req: http.IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > MAX_BODY) throw new HttpError(413, "Request body too large");
    chunks.push(chunk as Buffer);
  }
  try {
    const parsed = JSON.parse(Buffer.concat(chunks).toString("utf-8") || "{}");
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Error();
    return parsed as Record<string, unknown>;
  } catch {
    throw new HttpError(400, "Body must be a JSON object");
  }
}

class HttpError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

function serveFileWithRange(
  req: http.IncomingMessage,
  res: http.ServerResponse,
  filePath: string
): void {
  const stat = fs.statSync(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const contentType = MIME_TYPES[ext] ?? "application/octet-stream";
  const range = req.headers.range;

  if (range) {
    const match = /^bytes=(\d*)-(\d*)$/.exec(range);
    if (!match) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    const start = match[1] ? Number(match[1]) : 0;
    const end = match[2] ? Math.min(stat.size - 1, Number(match[2])) : stat.size - 1;
    if (start > end || start >= stat.size) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Content-Length": end - start + 1,
      "Content-Type": contentType,
    });
    fs.createReadStream(filePath, { start, end }).pipe(res);
    return;
  }

  res.writeHead(200, {
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
    "Content-Type": contentType,
  });
  fs.createReadStream(filePath).pipe(res);
}

export function startPreviewServer(projectDir: string, port = 4500): void {
  const resolvedRoot = path.resolve(projectDir);
  const config = loadProjectConfig(resolvedRoot);
  const envelopes = new Map<string, Promise<Float32Array>>();
  const mixRenders = new Map<string, Promise<{ duration: number; loudness: unknown }>>();

  const allowedHosts = new Set([`localhost:${port}`, `127.0.0.1:${port}`, `[::1]:${port}`]);
  const allowedOrigins = new Set([...allowedHosts].map((h) => `http://${h}`));
  const sendJson = (res: http.ServerResponse, status: number, body: unknown) => {
    res.writeHead(status, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(body));
  };

  const previewOut = path.join(resolvedRoot, ".hyperaudio", "preview.wav");
  let previewKey = "";
  let previewInfo: { duration: number; loudness: unknown } | undefined;
  let renderQueue: Promise<unknown> = Promise.resolve();

  /** Render the mix once per version of mix.json + sources; shared by master preview and spectrogram. */
  async function ensureMixRender(): Promise<{ duration: number; loudness: unknown }> {
    const check = await checkProject(resolvedRoot);
    const hash = crypto.createHash("sha1");
    hash.update(fs.readFileSync(path.join(resolvedRoot, config.entry)));
    for (const clip of check.tracks.flatMap((t) => t.clips)) {
      if (!fs.existsSync(clip.absPath)) continue;
      const st = fs.statSync(clip.absPath);
      hash.update(`${clip.absPath}:${st.mtimeMs}:${st.size}`);
    }
    const key = hash.digest("hex");
    if (key === previewKey && previewInfo && fs.existsSync(previewOut)) return previewInfo;
    let pending = mixRenders.get(key);
    if (!pending) {
      let lastPct = -1;
      const job = renderQueue.then(async () => {
        const tmp = `${previewOut}.${process.pid}.tmp.wav`;
        const result = await renderProject({
          projectDir: resolvedRoot,
          outPath: tmp,
          format: "wav",
          onProgress: (p) => {
            const pct = Math.floor(p.fraction * 100);
            if (pct === lastPct) return;
            lastPct = pct;
            broadcast({ type: "progress", fraction: p.fraction });
          },
        });
        fs.renameSync(tmp, previewOut);
        let loudness: unknown;
        if (result.duration <= LOUDNESS_MAX_SEC) {
          try {
            loudness = (await probeAudioFile(previewOut, true)).loudness;
          } catch {
            loudness = undefined;
          }
        }
        previewKey = key;
        previewInfo = { duration: result.duration, loudness };
        return previewInfo;
      });
      renderQueue = job.catch(() => undefined);
      pending = job.finally(() => mixRenders.delete(key));
      mixRenders.set(key, pending);
    }
    return pending;
  }

  const server = http.createServer(async (req, res) => {
    try {
      // DNS-rebinding / cross-site protection: only accept our own host and origin
      if (!allowedHosts.has(String(req.headers.host ?? ""))) {
        res.writeHead(403);
        res.end("Forbidden host");
        return;
      }
      const isWrite = req.method === "POST" || req.method === "PUT" || req.method === "DELETE";
      if (isWrite) {
        const origin = req.headers.origin;
        if (origin && !allowedOrigins.has(origin)) {
          res.writeHead(403);
          res.end("Forbidden origin");
          return;
        }
        if (!String(req.headers["content-type"] ?? "").startsWith("application/json")) {
          res.writeHead(415);
          res.end("Content-Type must be application/json");
          return;
        }
      }
      const parsedUrl = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      const reqPath = decodeURIComponent(parsedUrl.pathname);

      if (reqPath === "/__studio" || reqPath === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(getStudioHtml(config.name));
        return;
      }

      if (reqPath === "/__api/mix" && req.method === "GET") {
        const check = await checkProject(resolvedRoot);
        let mix = null;
        try {
          mix = loadMixConfig(resolvedRoot).mix;
        } catch {
          mix = null;
        }
        let raw = null;
        try {
          raw = edit.readRawMix(resolvedRoot).raw;
        } catch {
          raw = null;
        }
        sendJson(res, 200, { check, mix, raw });
        return;
      }

      // Replace the whole mix (used by undo/redo); schema-validated, atomic
      if (reqPath === "/__api/mix" && req.method === "POST") {
        const body = await readJsonBody(req);
        if (typeof body.raw !== "object" || body.raw === null) throw new HttpError(400, "Missing `raw` mix object");
        edit.writeRawMix(resolvedRoot, body.raw as Record<string, unknown>);
        sendJson(res, 200, { ok: true });
        return;
      }

      // Granular edits that write clean diffs back to mix.json
      if (reqPath === "/__api/edit" && req.method === "POST") {
        const body = await readJsonBody(req);
        const a = (body.args ?? {}) as Record<string, any>;
        let result: unknown;
        switch (body.op) {
          case "updateClip": result = edit.updateClip(resolvedRoot, String(a.clipId), a.patch ?? {}); break;
          case "moveClip": result = edit.moveClip(resolvedRoot, String(a.clipId), { start: a.start, trackId: a.trackId }); break;
          case "splitClip": result = await edit.splitClip(resolvedRoot, String(a.clipId), Number(a.at)); break;
          case "duplicateClip": result = edit.duplicateClip(resolvedRoot, String(a.clipId), a.start); break;
          case "removeClip": edit.removeClip(resolvedRoot, String(a.clipId)); result = { removed: a.clipId }; break;
          case "setTrack": result = edit.setTrack(resolvedRoot, String(a.trackId), a.patch ?? {}); break;
          case "setMaster": result = edit.setMaster(resolvedRoot, a.patch ?? {}); break;
          case "addMarker": result = edit.addMarker(resolvedRoot, a.marker ?? {}); break;
          case "updateMarker": result = edit.updateMarker(resolvedRoot, String(a.markerId), a.patch ?? {}); break;
          case "removeMarker": edit.removeMarker(resolvedRoot, String(a.markerId)); result = { removed: a.markerId }; break;
          default: throw new HttpError(400, `Unknown op "${String(body.op)}"`);
        }
        sendJson(res, 200, { ok: true, result });
        return;
      }

      if (reqPath === "/__api/peaks") {
        const src = parsedUrl.searchParams.get("src") ?? "";
        const inSec = Number(parsedUrl.searchParams.get("in") ?? "0");
        const durationSec = Number(parsedUrl.searchParams.get("duration") ?? "0");
        const bins = Number(parsedUrl.searchParams.get("bins") ?? "240");
        const target = path.resolve(resolvedRoot, src);

        if (!isInsideRoot(resolvedRoot, target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }

        const stat = fs.statSync(target);
        const key = `${target}:${stat.mtimeMs}:${stat.size}`;
        let pending = envelopes.get(key);
        if (!pending) {
          pending = extractPeakEnvelope(target);
          envelopes.set(key, pending);
          pending.catch(() => envelopes.delete(key));
        }
        const peaks = slicePeakEnvelope(await pending, inSec, durationSec, bins);

        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ peaks }));
        return;
      }

      // Clip audio, pre-processed exactly like the offline render up to gain/pan/fades (speed, pitch, loop, fx, EQ)
      if (reqPath === "/__api/clip-audio") {
        const clipId = parsedUrl.searchParams.get("id") ?? "";
        const check = await checkProject(resolvedRoot);
        const clip = check.tracks.flatMap((t) => t.clips).find((c) => c.id === clipId);
        if (!clip || !isInsideRoot(resolvedRoot, clip.absPath)) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }
        const { mix } = loadMixConfig(resolvedRoot);
        const stat = fs.statSync(clip.absPath);
        const layout = mix.channels === 1 ? "mono" : "stereo";
        const chain = buildClipSourceChain(clip, mix.sampleRate, layout);
        const hash = crypto
          .createHash("sha1")
          .update(JSON.stringify([clip.absPath, stat.mtimeMs, clip.in, clip.duration, clip.speed, clip.loop, chain, mix.sampleRate, layout]))
          .digest("hex")
          .slice(0, 20);
        const cached = path.join(resolvedRoot, ".hyperaudio", "cache", `clip-${hash}.wav`);
        if (!fs.existsSync(cached)) {
          fs.mkdirSync(path.dirname(cached), { recursive: true });
          const tmp = `${cached}.${process.pid}.tmp.wav`;
          await execFileAsync(
            "ffmpeg",
            [
              "-y", "-hide_banner", "-loglevel", "error",
              ...clipInputArgs(clip),
              "-af", `${chain.join(",")},atrim=0:${clip.duration.toFixed(4)}`,
              "-ar", String(mix.sampleRate), "-ac", String(mix.channels), "-c:a", "pcm_s16le",
              tmp,
            ],
            { maxBuffer: 20 * 1024 * 1024 }
          );
          fs.renameSync(tmp, cached);
        }
        serveFileWithRange(req, res, cached);
        return;
      }

      if (reqPath === "/__api/render-preview" && req.method === "POST") {
        const info = await ensureMixRender();
        sendJson(res, 200, {
          url: `/.hyperaudio/preview.wav?t=${Date.now()}`,
          duration: info.duration,
          loudness: info.loudness,
        });
        return;
      }

      // Spectrogram of the mix (or one track), time-aligned with the timeline (no legend)
      if (reqPath === "/__api/spectrogram") {
        const width = Math.min(8000, Math.max(200, Number(parsedUrl.searchParams.get("w") ?? "1400")));
        const height = Math.min(1000, Math.max(80, Number(parsedUrl.searchParams.get("h") ?? "200")));
        const track = parsedUrl.searchParams.get("track") ?? undefined;
        const entry = path.join(resolvedRoot, config.entry);
        const key = crypto
          .createHash("sha1")
          .update(fs.readFileSync(entry))
          .update(`${width}x${height}:${track ?? ""}`)
          .update(String(fs.readdirSync(path.join(resolvedRoot, "assets")).length))
          .digest("hex")
          .slice(0, 16);
        const out = path.join(resolvedRoot, ".hyperaudio", "cache", `spec-${key}.png`);
        if (!fs.existsSync(out)) {
          if (!track) await ensureMixRender();
          await renderSpectrogram({ target: track ? resolvedRoot : previewOut, outPath: out, width, height, legend: false, trackId: track });
        }
        serveFileWithRange(req, res, out);
        return;
      }

      const relPath = reqPath.replace(/^\/+/, "");
      const filePath = path.resolve(resolvedRoot, relPath);
      if (!isInsideRoot(resolvedRoot, filePath)) {
        res.writeHead(403);
        res.end("Forbidden");
        return;
      }
      if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      serveFileWithRange(req, res, filePath);
    } catch (err) {
      const e = err as Error;
      const status =
        err instanceof HttpError ? err.status
        : e.name === "ZodError" ? 422
        : /not found|invalid|outside|referenced|already exists|cannot|external|must|needs/i.test(e.message) ? 400
        : 500;
      if (res.headersSent) res.end();
      else sendJson(res, status, { error: e.message });
    }
  });

  const wss = new WebSocketServer({ server, path: "/__ws" });

  const watcher = chokidar.watch(resolvedRoot, {
    ignored: /(^|[\/\\])(\..|node_modules)/,
    ignoreInitial: true,
  });

  function broadcast(message: unknown): void {
    for (const client of wss.clients) {
      if (client.readyState === 1) client.send(JSON.stringify(message));
    }
  }

  watcher.on("all", () => broadcast({ type: "reload" }));

  server.on("error", (err: NodeJS.ErrnoException) => {
    console.error(`Failed to start Hyperaudio Studio on port ${port}: ${err.message}`);
    process.exit(1);
  });

  const shutdown = () => {
    void watcher.close();
    wss.close();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  server.listen(port, "127.0.0.1", () => {
    console.log(`Hyperaudio Studio running at http://localhost:${port}/__studio`);
  });
}

