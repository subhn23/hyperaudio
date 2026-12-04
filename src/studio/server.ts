import crypto from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import chokidar from "chokidar";
import { WebSocketServer } from "ws";
import { checkProject, loadMixConfig, loadProjectConfig } from "../core/project.js";
import { renderProject, sliceAudioFile } from "../core/renderer.js";
import { extractAudioPeaks } from "../core/waveform.js";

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

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function isInsideRoot(root: string, target: string): boolean {
  const rel = path.relative(root, target);
  return rel !== "" && !rel.startsWith("..") && !path.isAbsolute(rel);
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
  const peakCache = new Map<string, number[]>();

  const server = http.createServer(async (req, res) => {
    try {
      const parsedUrl = new URL(req.url ?? "/", `http://127.0.0.1:${port}`);
      const reqPath = decodeURIComponent(parsedUrl.pathname);

      if (reqPath === "/__studio" || reqPath === "/") {
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(getStudioHtml(config.name));
        return;
      }

      if (reqPath === "/__api/mix") {
        const check = await checkProject(resolvedRoot);
        let rawMix = null;
        try {
          rawMix = loadMixConfig(resolvedRoot).mix;
        } catch {
          rawMix = null;
        }
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ check, mix: rawMix }));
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
        const key = `${target}:${stat.mtimeMs}:${inSec}:${durationSec}:${bins}`;
        let peaks = peakCache.get(key);
        if (!peaks) {
          const data = await extractAudioPeaks(target, {
            startSec: inSec > 0 ? inSec : undefined,
            durationSec: durationSec > 0 ? durationSec : undefined,
            bins,
          });
          peaks = data.peaks;
          peakCache.set(key, peaks);
        }

        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(JSON.stringify({ peaks }));
        return;
      }

      if (reqPath === "/__api/clip-audio") {
        const src = parsedUrl.searchParams.get("src") ?? "";
        const inSec = Math.max(0, Number(parsedUrl.searchParams.get("in") ?? "0"));
        const durationSec = Number(parsedUrl.searchParams.get("duration") ?? "0");
        const target = path.resolve(resolvedRoot, src);

        if (!isInsideRoot(resolvedRoot, target) || !fs.existsSync(target) || !fs.statSync(target).isFile()) {
          res.writeHead(404);
          res.end("Not found");
          return;
        }

        // Fast-slice segment into .hyperaudio/cache for instant browser playback even on huge files
        const stat = fs.statSync(target);
        const hash = crypto
          .createHash("sha1")
          .update(`${target}:${stat.mtimeMs}:${inSec}:${durationSec}`)
          .digest("hex")
          .slice(0, 16);
        const cachedWav = path.join(resolvedRoot, ".hyperaudio", "cache", `${hash}.wav`);
        if (!fs.existsSync(cachedWav)) {
          await sliceAudioFile({
            inputPath: target,
            outPath: cachedWav,
            inSec,
            durationSec: durationSec > 0 ? durationSec : undefined,
          });
        }
        serveFileWithRange(req, res, cachedWav);
        return;
      }

      if (reqPath === "/__api/render-preview" && req.method === "POST") {
        const previewOut = path.join(resolvedRoot, ".hyperaudio", "preview.wav");
        const result = await renderProject({
          projectDir: resolvedRoot,
          outPath: previewOut,
          format: "wav",
        });
        res.writeHead(200, { "Content-Type": "application/json; charset=utf-8" });
        res.end(
          JSON.stringify({
            url: `/.hyperaudio/preview.wav?t=${Date.now()}`,
            duration: result.duration,
          })
        );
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
      res.writeHead(500, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ error: (err as Error).message }));
    }
  });

  const wss = new WebSocketServer({ server, path: "/__ws" });

  const watcher = chokidar.watch(resolvedRoot, {
    ignored: /(^|[\/\\])(\..|node_modules)/,
    ignoreInitial: true,
  });

  watcher.on("all", () => {
    for (const client of wss.clients) {
      if (client.readyState === 1) {
        client.send(JSON.stringify({ type: "reload" }));
      }
    }
  });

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

  server.listen(port, () => {
    console.log(`Hyperaudio Studio running at http://localhost:${port}/__studio`);
  });
}

function getStudioHtml(projectName: string): string {
  const safeName = escapeHtml(projectName);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Hyperaudio Studio — ${safeName}</title>
  <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    body {
      font-family: system-ui, -apple-system, sans-serif;
      background: #0b1120;
      color: #e2e8f0;
      height: 100vh;
      display: flex;
      flex-direction: column;
      overflow: hidden;
    }
    header {
      height: 52px;
      background: #111827;
      border-bottom: 1px solid #1e293b;
      display: flex;
      align-items: center;
      justify-content: space-between;
      padding: 0 16px;
      gap: 12px;
      font-size: 13px;
    }
    .brand { display: flex; align-items: center; gap: 10px; font-weight: 600; min-width: 0; }
    .ws-dot { width: 8px; height: 8px; border-radius: 50%; background: #64748b; }
    .ws-dot.connected { background: #22c55e; }
    .badge { background: #0a7690; color: #fff; font-size: 11px; padding: 2px 8px; border-radius: 999px; }
    .transport { display: flex; align-items: center; gap: 8px; }
    .timecode {
      font-family: ui-monospace, SFMono-Regular, monospace;
      background: #0f172a;
      border: 1px solid #334155;
      padding: 4px 10px;
      border-radius: 6px;
      font-size: 13px;
      min-width: 110px;
      text-align: center;
    }
    .controls { display: flex; align-items: center; gap: 6px; }
    button {
      background: #1e293b;
      color: #e2e8f0;
      border: 1px solid #334155;
      padding: 6px 11px;
      border-radius: 6px;
      cursor: pointer;
      font-size: 12px;
    }
    button:hover { background: #283548; }
    button.primary { background: #0a7690; border-color: #0e8aa8; color: #fff; }
    button.primary:hover { background: #0d89a7; }
    button.active { background: #38bdf8; color: #0f172a; border-color: #38bdf8; font-weight: 600; }
    #issuesBar {
      display: none;
      background: #3f1d24;
      color: #fecdd3;
      padding: 6px 16px;
      font-size: 12px;
      border-bottom: 1px solid #7f1d1d;
    }
    .workspace { flex: 1; display: flex; overflow: hidden; }
    .headers {
      width: 240px;
      flex-shrink: 0;
      background: #0f172a;
      border-right: 1px solid #1e293b;
      display: flex;
      flex-direction: column;
    }
    .ruler-corner {
      height: 34px;
      border-bottom: 1px solid #1e293b;
      display: flex;
      align-items: center;
      padding: 0 12px;
      font-size: 11px;
      color: #94a3b8;
      text-transform: uppercase;
      letter-spacing: 0.06em;
    }
    .track-header {
      height: 110px;
      border-bottom: 1px solid #1e293b;
      padding: 12px;
      display: flex;
      flex-direction: column;
      justify-content: space-between;
    }
    .track-title { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; font-size: 13px; }
    .role-pill { font-size: 10px; text-transform: uppercase; padding: 2px 6px; border-radius: 4px; background: #1e293b; color: #94a3b8; }
    .track-meta { font-size: 11px; color: #94a3b8; }
    .track-btns { display: flex; gap: 6px; }
    .track-btns button { padding: 3px 8px; font-size: 11px; }
    .track-btns button.muted { background: #991b1b; border-color: #dc2626; color: #fff; }
    .track-btns button.soloed { background: #d97706; border-color: #f59e0b; color: #fff; }
    .timeline-scroll { flex: 1; overflow: auto; position: relative; background: #090e1a; }
    .timeline-inner { position: relative; min-height: 100%; }
    #ruler {
      height: 34px;
      background: #111827;
      border-bottom: 1px solid #1e293b;
      position: sticky;
      top: 0;
      z-index: 5;
      cursor: pointer;
    }
    .tick { position: absolute; top: 0; bottom: 0; border-left: 1px solid #334155; font-size: 10px; color: #94a3b8; padding: 4px 0 0 4px; pointer-events: none; }
    .lane { height: 110px; border-bottom: 1px solid #1e293b; position: relative; }
    .clip {
      position: absolute;
      top: 10px;
      height: 90px;
      border-radius: 6px;
      border: 1px solid rgba(56, 189, 248, 0.7);
      background: rgba(56, 189, 248, 0.14);
      overflow: hidden;
    }
    .clip.music { border-color: rgba(45, 212, 191, 0.7); background: rgba(45, 212, 191, 0.14); }
    .clip.sfx { border-color: rgba(245, 158, 11, 0.75); background: rgba(245, 158, 11, 0.14); }
    .clip.ambience { border-color: rgba(167, 139, 250, 0.75); background: rgba(167, 139, 250, 0.14); }
    .clip-label {
      position: absolute;
      top: 4px;
      left: 6px;
      font-size: 11px;
      font-weight: 600;
      color: #f8fafc;
      text-shadow: 0 1px 2px rgba(0, 0, 0, 0.8);
      pointer-events: none;
      z-index: 2;
      white-space: nowrap;
    }
    .clip canvas { width: 100%; height: 100%; display: block; }
    #playhead {
      position: absolute;
      top: 0;
      bottom: 0;
      width: 2px;
      background: #f43f5e;
      pointer-events: none;
      z-index: 8;
      left: 0;
    }
    footer {
      height: 36px;
      background: #111827;
      border-top: 1px solid #1e293b;
      padding: 0 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      font-size: 12px;
      color: #94a3b8;
    }
  </style>
</head>
<body>
  <header>
    <div class="brand">
      <span class="ws-dot" id="wsDot"></span>
      <span>Hyperaudio Studio</span>
      <span class="badge">${safeName}</span>
    </div>
    <div class="transport">
      <button onclick="seekTo(0)">|&lt;</button>
      <button class="primary" id="playBtn" onclick="togglePlay()">Play</button>
      <button onclick="stopPlayback()">Stop</button>
      <div class="timecode" id="timecode">00:00.00</div>
    </div>
    <div class="controls">
      <button onclick="setPps(pxPerSec * 0.75)">-</button>
      <button onclick="setPps(pxPerSec * 1.35)">+</button>
      <button onclick="fitTimeline()">Fit</button>
      <button id="masterBtn" onclick="renderMasterPreview()">Render Master Preview</button>
      <button onclick="loadMix()">Reload</button>
    </div>
  </header>
  <div id="issuesBar"></div>
  <div class="workspace">
    <div class="headers">
      <div class="ruler-corner">Tracks</div>
      <div id="trackHeaders"></div>
    </div>
    <div class="timeline-scroll" id="scrollArea">
      <div class="timeline-inner" id="timelineInner">
        <div id="ruler"></div>
        <div id="lanes"></div>
        <div id="playhead"></div>
      </div>
    </div>
  </div>
  <footer>
    <span id="statusText">Loading mix.json…</span>
    <span id="masterMeta"></span>
  </footer>
  <script>
    const wsDot = document.getElementById('wsDot');
    const issuesBar = document.getElementById('issuesBar');
    const trackHeaders = document.getElementById('trackHeaders');
    const lanes = document.getElementById('lanes');
    const ruler = document.getElementById('ruler');
    const timelineInner = document.getElementById('timelineInner');
    const scrollArea = document.getElementById('scrollArea');
    const playhead = document.getElementById('playhead');
    const timecode = document.getElementById('timecode');
    const playBtn = document.getElementById('playBtn');
    const masterBtn = document.getElementById('masterBtn');
    const statusText = document.getElementById('statusText');
    const masterMeta = document.getElementById('masterMeta');

    let mixState = null;
    let pxPerSec = 40;
    let totalDuration = 30;
    let playOffset = 0;
    let isPlaying = false;
    let playStartedAt = 0;
    let rafId = null;
    let audioCtx = null;
    let activeSources = [];
    let decodedBuffers = new Map();
    let localMute = new Map();
    let localSolo = new Map();
    let masterAudio = null;
    let usingMaster = false;

    function formatTime(sec) {
      const s = Math.max(0, sec);
      const m = Math.floor(s / 60);
      const r = (s % 60).toFixed(2).padStart(5, '0');
      return String(m).padStart(2, '0') + ':' + r;
    }

    function updatePlayheadUI() {
      const pos = Math.min(totalDuration, Math.max(0, playOffset));
      playhead.style.left = (pos * pxPerSec) + 'px';
      timecode.textContent = formatTime(pos);
    }

    function setPps(next) {
      pxPerSec = Math.min(300, Math.max(4, next));
      renderTimeline();
    }

    function fitTimeline() {
      const avail = Math.max(300, scrollArea.clientWidth - 40);
      pxPerSec = Math.min(300, Math.max(4, avail / Math.max(1, totalDuration)));
      renderTimeline();
    }

    async function loadMix() {
      const res = await fetch('/__api/mix');
      const data = await res.json();
      mixState = data;
      totalDuration = Math.max(1, data.check.duration || 10);

      const errs = (data.check.issues || []).filter(i => i.level === 'error');
      if (errs.length > 0) {
        issuesBar.style.display = 'block';
        issuesBar.textContent = errs.map(e => e.message).join(' | ');
      } else {
        issuesBar.style.display = 'none';
      }

      for (const t of data.check.tracks) {
        if (!localMute.has(t.id)) localMute.set(t.id, t.mute);
        if (!localSolo.has(t.id)) localSolo.set(t.id, t.solo);
      }

      const ln = data.mix?.master?.loudnorm;
      masterMeta.textContent = 'SR: ' + (data.mix?.sampleRate || 48000) + ' Hz · ' +
        (ln?.enabled ? ('Loudnorm ' + ln.targetI + ' LUFS') : 'Loudnorm off');
      statusText.textContent = data.check.tracks.length + ' tracks · ' + totalDuration.toFixed(2) + 's';

      renderTimeline();
    }

    function renderTimeline() {
      if (!mixState) return;
      const width = Math.max(scrollArea.clientWidth, Math.ceil(totalDuration * pxPerSec) + 40);
      timelineInner.style.width = width + 'px';

      // Ruler ticks
      ruler.innerHTML = '';
      const step = pxPerSec >= 60 ? 1 : pxPerSec >= 20 ? 5 : pxPerSec >= 8 ? 15 : 30;
      for (let s = 0; s <= totalDuration; s += step) {
        const tick = document.createElement('div');
        tick.className = 'tick';
        tick.style.left = (s * pxPerSec) + 'px';
        tick.textContent = s + 's';
        ruler.appendChild(tick);
      }

      trackHeaders.innerHTML = '';
      lanes.innerHTML = '';

      for (const track of mixState.check.tracks) {
        const isMuted = localMute.get(track.id);
        const isSolo = localSolo.get(track.id);

        const hdr = document.createElement('div');
        hdr.className = 'track-header';
        hdr.innerHTML =
          '<div>' +
            '<div class="track-title"><span>' + track.name + '</span><span class="role-pill">' + track.role + '</span></div>' +
            '<div class="track-meta">' + track.gainDb + ' dB · pan ' + track.pan + '</div>' +
          '</div>' +
          '<div class="track-btns">' +
            '<button class="' + (isMuted ? 'muted' : '') + '" onclick="toggleMute(\\'' + track.id + '\\')">M</button>' +
            '<button class="' + (isSolo ? 'soloed' : '') + '" onclick="toggleSolo(\\'' + track.id + '\\')">S</button>' +
          '</div>';
        trackHeaders.appendChild(hdr);

        const lane = document.createElement('div');
        lane.className = 'lane';

        for (const clip of track.clips) {
          const el = document.createElement('div');
          el.className = 'clip ' + track.role;
          el.style.left = (clip.start * pxPerSec) + 'px';
          el.style.width = Math.max(6, clip.duration * pxPerSec) + 'px';
          el.title = clip.id + ' | start ' + clip.start + 's | in ' + clip.in + 's | dur ' + clip.duration.toFixed(2) + 's | ' + clip.gainDb + ' dB';

          const lbl = document.createElement('div');
          lbl.className = 'clip-label';
          lbl.textContent = clip.id + ' (' + clip.duration.toFixed(1) + 's)';
          el.appendChild(lbl);

          const cvs = document.createElement('canvas');
          cvs.width = Math.max(20, Math.round(clip.duration * pxPerSec));
          cvs.height = 90;
          el.appendChild(cvs);
          lane.appendChild(el);
          drawClipPeaks(cvs, clip, track.role);
        }

        lanes.appendChild(lane);
      }
      updatePlayheadUI();
    }

    async function drawClipPeaks(canvas, clip, role) {
      const bins = Math.min(800, Math.max(24, Math.floor(canvas.width / 2)));
      const url = '/__api/peaks?src=' + encodeURIComponent(clip.src) +
        '&in=' + clip.in + '&duration=' + (clip.duration * clip.speed) + '&bins=' + bins;
      const res = await fetch(url);
      if (!res.ok) return;
      const { peaks } = await res.json();
      const ctx = canvas.getContext('2d');
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      const colors = { voice: '#38bdf8', music: '#2dd4bf', sfx: '#f59e0b', ambience: '#a78bfa' };
      ctx.fillStyle = colors[role] || '#38bdf8';
      const mid = canvas.height / 2;
      const maxH = canvas.height / 2 - 12;
      for (let i = 0; i < peaks.length; i++) {
        const x = (i / peaks.length) * canvas.width;
        const h = Math.max(2, peaks[i] * maxH * 2);
        ctx.fillRect(x, mid - h / 2, Math.max(1, canvas.width / peaks.length - 0.5), h);
      }
    }

    function toggleMute(id) {
      localMute.set(id, !localMute.get(id));
      renderTimeline();
      if (isPlaying && !usingMaster) { pausePlayback(); startMultitrack(); }
    }

    function toggleSolo(id) {
      localSolo.set(id, !localSolo.get(id));
      renderTimeline();
      if (isPlaying && !usingMaster) { pausePlayback(); startMultitrack(); }
    }

    async function getClipBuffer(clip) {
      const key = clip.src + ':' + clip.in + ':' + clip.duration;
      if (decodedBuffers.has(key)) return decodedBuffers.get(key);
      const url = '/__api/clip-audio?src=' + encodeURIComponent(clip.src) +
        '&in=' + clip.in + '&duration=' + (clip.duration * clip.speed);
      const res = await fetch(url);
      const arr = await res.arrayBuffer();
      const buf = await audioCtx.decodeAudioData(arr);
      decodedBuffers.set(key, buf);
      return buf;
    }

    async function startMultitrack() {
      if (!mixState) return;
      if (!audioCtx) audioCtx = new AudioContext();
      if (audioCtx.state === 'suspended') await audioCtx.resume();
      usingMaster = false;

      const tracks = mixState.check.tracks;
      const hasSolo = tracks.some(t => !localMute.get(t.id) && localSolo.get(t.id));
      const activeTracks = tracks.filter(t => !localMute.get(t.id) && (!hasSolo || localSolo.get(t.id)));

      statusText.textContent = 'Buffering clips…';
      const scheduled = [];
      for (const track of activeTracks) {
        for (const clip of track.clips) {
          const buf = await getClipBuffer(clip);
          scheduled.push({ track, clip, buf });
        }
      }

      const now = audioCtx.currentTime;
      playStartedAt = now - playOffset;
      activeSources = [];

      for (const item of scheduled) {
        const { track, clip, buf } = item;
        const clipEnd = clip.start + clip.duration;
        if (clipEnd <= playOffset) continue;

        const srcNode = audioCtx.createBufferSource();
        srcNode.buffer = buf;
        srcNode.playbackRate.value = clip.speed;
        const gainNode = audioCtx.createGain();
        const db = (track.gainDb || 0) + (clip.gainDb || 0);
        gainNode.gain.value = Math.pow(10, db / 20);
        srcNode.connect(gainNode).connect(audioCtx.destination);

        if (playOffset <= clip.start) {
          srcNode.start(now + (clip.start - playOffset), 0, clip.duration);
        } else {
          const offsetInClip = playOffset - clip.start;
          srcNode.start(now, offsetInClip, Math.max(0.01, clip.duration - offsetInClip));
        }
        activeSources.push(srcNode);
      }

      isPlaying = true;
      playBtn.textContent = 'Pause';
      statusText.textContent = 'Playing multi-track preview';
      tickLoop();
    }

    function tickLoop() {
      if (!isPlaying) return;
      if (usingMaster && masterAudio) {
        playOffset = masterAudio.currentTime;
        if (masterAudio.ended) { stopPlayback(); return; }
      } else if (audioCtx) {
        playOffset = audioCtx.currentTime - playStartedAt;
        if (playOffset >= totalDuration) { stopPlayback(); return; }
      }
      updatePlayheadUI();
      rafId = requestAnimationFrame(tickLoop);
    }

    function pausePlayback() {
      isPlaying = false;
      playBtn.textContent = 'Play';
      if (rafId) cancelAnimationFrame(rafId);
      for (const s of activeSources) { try { s.stop(); } catch {} }
      activeSources = [];
      if (masterAudio) masterAudio.pause();
    }

    function stopPlayback() {
      pausePlayback();
      playOffset = 0;
      if (masterAudio) masterAudio.currentTime = 0;
      updatePlayheadUI();
    }

    function togglePlay() {
      if (isPlaying) {
        pausePlayback();
      } else if (usingMaster && masterAudio) {
        masterAudio.currentTime = playOffset;
        masterAudio.play();
        isPlaying = true;
        playBtn.textContent = 'Pause';
        tickLoop();
      } else {
        startMultitrack();
      }
    }

    function seekTo(sec) {
      const wasPlaying = isPlaying;
      pausePlayback();
      playOffset = Math.min(totalDuration, Math.max(0, sec));
      updatePlayheadUI();
      if (wasPlaying) togglePlay();
    }

    async function renderMasterPreview() {
      masterBtn.disabled = true;
      masterBtn.textContent = 'Rendering…';
      statusText.textContent = 'Running FFmpeg DSP & loudnorm…';
      try {
        const res = await fetch('/__api/render-preview', { method: 'POST' });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Render failed');
        pausePlayback();
        masterAudio = new Audio(data.url);
        usingMaster = true;
        masterBtn.classList.add('active');
        masterAudio.currentTime = playOffset;
        masterAudio.play();
        isPlaying = true;
        playBtn.textContent = 'Pause';
        statusText.textContent = 'Playing rendered FFmpeg master (.wav)';
        tickLoop();
      } catch (err) {
        statusText.textContent = 'Render error: ' + err.message;
      } finally {
        masterBtn.disabled = false;
        masterBtn.textContent = 'Render Master Preview';
      }
    }

    ruler.addEventListener('click', (e) => {
      const rect = ruler.getBoundingClientRect();
      const x = e.clientX - rect.left;
      seekTo(x / pxPerSec);
    });

    window.addEventListener('keydown', (e) => {
      if (e.code === 'Space' && e.target.tagName !== 'BUTTON') {
        e.preventDefault();
        togglePlay();
      }
    });

    const proto = location.protocol === 'https:' ? 'wss://' : 'ws://';
    const ws = new WebSocket(proto + location.host + '/__ws');
    ws.onopen = () => wsDot.classList.add('connected');
    ws.onclose = () => wsDot.classList.remove('connected');
    ws.onmessage = (e) => {
      const msg = JSON.parse(e.data);
      if (msg.type === 'reload') {
        decodedBuffers.clear();
        usingMaster = false;
        masterBtn.classList.remove('active');
        loadMix();
      }
    };

    loadMix().then(() => fitTimeline());
  </script>
</body>
</html>`;
}
