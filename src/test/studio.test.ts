import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import net from "node:net";
import path from "node:path";
import test, { after, before } from "node:test";
import { getStudioHtml } from "../studio/ui.js";
import { makeSine, meanVolumeDb, NO_MASTER, tmpProject, writeMix } from "./helpers.js";

let dir: string;
let port: number;
let child: ReturnType<typeof spawn>;

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}

function request(opts: { method?: string; path: string; body?: unknown; headers?: Record<string, string>; host?: string; raw?: string }): Promise<{ status: number; body: Buffer; json: any }> {
  return new Promise((resolve, reject) => {
    const payload = opts.raw ?? (opts.body === undefined ? undefined : JSON.stringify(opts.body));
    const req = http.request(
      { host: "127.0.0.1", port, agent: false, method: opts.method ?? "GET", path: opts.path, headers: { ...(opts.host ? { Host: opts.host } : {}), ...(payload ? { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) } : {}), ...opts.headers } },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (c) => chunks.push(c));
        res.on("end", () => {
          const body = Buffer.concat(chunks);
          let json: any;
          try { json = JSON.parse(body.toString()); } catch { json = undefined; }
          resolve({ status: res.statusCode ?? 0, body, json });
        });
      }
    );
    req.on("error", reject);
    if (payload) req.write(payload);
    req.end();
  });
}

before(async () => {
  dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 4, 0.4);
  writeMix(dir, {
    master: NO_MASTER,
    duration: 8,
    tracks: [
      { id: "voice", role: "voice", clips: [{ id: "c1", src: "assets/a.wav", start: 1, speed: 2, fx: [{ type: "pitch", semitones: 12 }] }] },
      { id: "bgm", role: "music", clips: [] },
    ],
  });
  fs.writeFileSync(path.join(path.dirname(dir), "outside-secret.txt"), "secret");
  port = await freePort();
  child = spawn(process.execPath, [path.resolve("dist/cli.js"), "preview", dir, "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("studio did not start")), 8000);
    child.stdout!.on("data", (d) => { if (String(d).includes("running")) { clearTimeout(t); resolve(); } });
    child.on("exit", () => reject(new Error("studio exited")));
  });
});

after(() => {
  child?.kill("SIGTERM");
});

test("studio client script is syntactically valid and html escapes the project name", () => {
  const html = getStudioHtml('<img src=x onerror=alert(1)>');
  assert.ok(!html.includes("<img src=x"));
  const js = html.split("<script>")[1].split("</script>")[0];
  assert.doesNotThrow(() => new Function(js));
  for (const id of ["undoBtn", "redoBtn", "specBtn", "masterMeter", "trackHeaders", "lanes"]) assert.ok(html.includes(`id="${id}"`), id);
});

test("GET /__api/mix returns raw, parsed and checked mix", async () => {
  const r = await request({ path: "/__api/mix" });
  assert.equal(r.status, 200);
  assert.equal(r.json.raw.tracks.length, 2);
  assert.equal(r.json.check.ok, true);
  assert.equal(r.json.check.tracks[0].clips[0].config.fx[0].type, "pitch");
});

test("edit ops write mix.json; invalid edits are rejected with 4xx and leave file intact", async () => {
  const before = fs.readFileSync(path.join(dir, "mix.json"), "utf-8");
  let r = await request({ method: "POST", path: "/__api/edit", body: { op: "updateClip", args: { clipId: "c1", patch: { gainDb: -3 } } } });
  assert.equal(r.status, 200);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8")).tracks[0].clips[0].gainDb, -3);

  r = await request({ method: "POST", path: "/__api/edit", body: { op: "updateClip", args: { clipId: "c1", patch: { gainDb: 999 } } } });
  assert.equal(r.status, 422);
  r = await request({ method: "POST", path: "/__api/edit", body: { op: "removeClip", args: { clipId: "nope" } } });
  assert.equal(r.status, 400);
  r = await request({ method: "POST", path: "/__api/edit", body: { op: "bogus", args: {} } });
  assert.equal(r.status, 400);
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8")).tracks[0].clips[0].gainDb, -3);

  // undo through the full-mix endpoint
  r = await request({ method: "POST", path: "/__api/mix", body: { raw: JSON.parse(before) } });
  assert.equal(r.status, 200);
  assert.equal(fs.readFileSync(path.join(dir, "mix.json"), "utf-8").includes('"gainDb": -3'), false);
  r = await request({ method: "POST", path: "/__api/mix", body: { raw: { tracks: "bad" } } });
  assert.equal(r.status, 422);
});

test("move, split, duplicate, markers and track ops over HTTP", async () => {
  const edit = (op: string, args: unknown) => request({ method: "POST", path: "/__api/edit", body: { op, args } });
  assert.equal((await edit("moveClip", { clipId: "c1", start: 0.5, trackId: "bgm" })).status, 200);
  let m = JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8"));
  assert.equal(m.tracks[1].clips[0].start, 0.5);
  assert.equal((await edit("splitClip", { clipId: "c1", at: 1.0 })).status, 200);
  assert.equal((await edit("duplicateClip", { clipId: "c1", start: 5 })).status, 200);
  const mk = await edit("addMarker", { marker: { t: 1, end: 2, label: "R" } });
  assert.equal(mk.status, 200);
  assert.equal((await edit("updateMarker", { markerId: mk.json.result.id, patch: { label: "R2" } })).status, 200);
  assert.equal((await edit("removeMarker", { markerId: mk.json.result.id })).status, 200);
  assert.equal((await edit("setTrack", { trackId: "voice", patch: { mute: true, gainDb: -6, pan: 0.5 } })).status, 200);
  assert.equal((await edit("setTrack", { trackId: "voice", patch: { mute: false } })).status, 200);
  assert.equal((await edit("setMaster", { patch: { gainDb: -1 } })).status, 200);
  m = JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8"));
  assert.equal(m.tracks[0].pan, 0.5);
  assert.equal(m.master.gainDb, -1);
});

test("clip-audio is rendered with speed and pitch applied (server-side preprocessing)", async () => {
  // reset to a known clip
  writeMix(dir, { master: NO_MASTER, duration: 8, tracks: [{ id: "voice", role: "voice", clips: [{ id: "c1", src: "assets/a.wav", start: 1, speed: 2, fx: [{ type: "pitch", semitones: 12 }] }] }] });
  const r = await request({ path: "/__api/clip-audio?id=c1" });
  assert.equal(r.status, 200);
  const f = path.join(dir, "clip.wav");
  fs.writeFileSync(f, r.body);
  const dur = parseFloat(execFileSync("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", f], { encoding: "utf-8" }));
  assert.ok(Math.abs(dur - 2) < 0.1, `duration ${dur}`); // 4 s source at 2x
  assert.ok(meanVolumeDb(f) > -40);
  assert.equal((await request({ path: "/__api/clip-audio?id=missing" })).status, 404);
});

test("peaks, spectrogram, render-preview with loudness", async () => {
  const p = await request({ path: "/__api/peaks?src=assets/a.wav&bins=20" });
  assert.equal(p.json.peaks.length, 20);
  const s = await request({ path: "/__api/spectrogram?w=400&h=100" });
  assert.equal(s.status, 200);
  assert.equal(s.body.subarray(1, 4).toString(), "PNG");
  const rp = await request({ method: "POST", path: "/__api/render-preview", body: {} });
  assert.equal(rp.status, 200);
  assert.ok(rp.json.loudness && Number.isFinite(rp.json.loudness.integratedLufs));
  const wav = await request({ path: rp.json.url.split("?")[0] });
  assert.equal(wav.status, 200);
});

test("security: host, origin, content-type, traversal, symlink", async () => {
  assert.equal((await request({ path: "/__api/mix", host: "evil.example.com" })).status, 403);
  assert.equal((await request({ method: "POST", path: "/__api/edit", body: { op: "setMaster", args: { patch: {} } }, headers: { Origin: "http://evil.example.com" } })).status, 403);
  const noCt = await new Promise<number>((resolve) => {
    const req = http.request({ host: "127.0.0.1", port, agent: false, method: "POST", path: "/__api/edit", headers: { "Content-Type": "text/plain" } }, (res) => { res.resume(); resolve(res.statusCode ?? 0); });
    req.end("{}");
  });
  assert.equal(noCt, 415);
  assert.equal((await request({ method: "POST", path: "/__api/edit", raw: "not json" })).status, 400);
  // Oversized bodies are refused: either a 413 or the connection is cut while the client is still writing
  const big = await request({ method: "POST", path: "/__api/mix", raw: JSON.stringify({ pad: "x".repeat(5 * 1024 * 1024) }) }).then((r) => r.status, (e: NodeJS.ErrnoException) => e.code);
  assert.ok(big === 413 || big === "ECONNRESET" || big === "EPIPE", String(big));
  assert.equal((await request({ path: "/..%2Foutside-secret.txt" })).status, 403);
  assert.equal((await request({ path: "/__api/peaks?src=../outside-secret.txt" })).status, 404);
  fs.symlinkSync(path.join(path.dirname(dir), "outside-secret.txt"), path.join(dir, "link.txt"));
  assert.equal((await request({ path: "/link.txt" })).status, 403);
  assert.equal((await request({ path: "/mix.json" })).status, 200);
});

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
test("headless Chrome renders tracks and clips without script errors", { skip: !fs.existsSync(CHROME) }, async () => {
  writeMix(dir, {
    master: NO_MASTER,
    duration: 8,
    markers: [{ id: "m1", t: 2, label: "Mark" }],
    tracks: [
      { id: "voice", role: "voice", clips: [{ id: "c1", src: "assets/a.wav", start: 1, fadeIn: 0.5 }] },
      { id: "bus", role: "bus" },
    ],
  });
  const out = execFileSync(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", "--virtual-time-budget=6000", "--dump-dom", `http://127.0.0.1:${port}/__studio`], { encoding: "utf-8", timeout: 30000 });
  assert.match(out, /class="clip/);
  assert.match(out, /data-clip="c1"/);
  assert.match(out, /Mark/);
  assert.match(out, /role-pill">bus/);
  assert.match(out, /id="statusText"[^>]*>2 tracks/, "status line shows the loaded mix, not an error");
});
