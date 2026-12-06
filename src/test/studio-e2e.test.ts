import assert from "node:assert/strict";
import { ChildProcess, spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import WebSocket from "ws";
import { makeSine, NO_MASTER, tmpProject, writeMix } from "./helpers.js";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";

function freePort(): Promise<number> {
  return new Promise((resolve) => {
    const s = net.createServer();
    s.listen(0, "127.0.0.1", () => {
      const p = (s.address() as net.AddressInfo).port;
      s.close(() => resolve(p));
    });
  });
}
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function setupEdit() {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 6, 0.4);
  writeMix(dir, {
    master: NO_MASTER,
    duration: 12,
    tracks: [
      { id: "voice", role: "voice", clips: [{ id: "c1", src: "assets/a.wav", start: 1, duration: 4 }] },
      { id: "bgm", role: "music", clips: [] },
    ],
  });
  return dir;
}

test("studio e2e: drag/trim/fade/split/undo/track controls/markers write back to mix.json", { skip: !fs.existsSync(CHROME) && "Chrome not installed", timeout: 120000 }, async () => {
  const dir = setupEdit();
  const mixFile = path.join(dir, "mix.json");
  const readMix = () => JSON.parse(fs.readFileSync(mixFile, "utf-8"));
  const waitFor = async <T>(fn: () => T | undefined | false, what: string, ms = 5000): Promise<T> => {
    const t0 = Date.now();
    for (;;) {
      const v = fn();
      if (v) return v as T;
      if (Date.now() - t0 > ms) throw new Error(`timeout waiting for ${what}`);
      await sleep(60);
    }
  };

  const port = await freePort();
  const studio = spawn(process.execPath, [path.resolve("dist/cli.js"), "preview", dir, "--port", String(port)], { stdio: ["ignore", "pipe", "pipe"] });
  await new Promise<void>((resolve) => studio.stdout!.on("data", (d) => String(d).includes("running") && resolve()));

  const dbgPort = await freePort();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "chrome-prof-"));
  const chrome: ChildProcess = spawn(CHROME, ["--headless=new", "--disable-gpu", "--no-sandbox", `--remote-debugging-port=${dbgPort}`, `--user-data-dir=${profile}`, "--window-size=1500,800", "about:blank"], { stdio: "ignore" });
  let ws: WebSocket | undefined;
  try {
    let tabs: Array<{ type: string; webSocketDebuggerUrl: string }> = [];
    for (let i = 0; i < 50 && !tabs.length; i++) {
      try {
        tabs = (await (await fetch(`http://127.0.0.1:${dbgPort}/json`)).json()) as typeof tabs;
        tabs = tabs.filter((t) => t.type === "page");
      } catch { await sleep(200); }
    }
    assert.ok(tabs.length, "chrome page target");
    ws = new WebSocket(tabs[0].webSocketDebuggerUrl);
    await new Promise((r) => ws!.once("open", r));
    let id = 0;
    const pending = new Map<number, (m: any) => void>();
    ws.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.id && pending.has(m.id)) pending.get(m.id)!(m); });
    const cdp = (method: string, params: object = {}) => new Promise<any>((resolve, reject) => {
      const i = ++id;
      pending.set(i, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)));
      ws!.send(JSON.stringify({ id: i, method, params }));
    });
    const evalJs = async (expr: string) => {
      const r = await cdp("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: true });
      if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails));
      return r.result.value;
    };
    const mouse = (type: string, x: number, y: number) => cdp("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1 });
    const drag = async (x0: number, y0: number, dx: number, dy = 0) => {
      await mouse("mouseMoved", x0, y0);
      await mouse("mousePressed", x0, y0);
      for (let s = 1; s <= 6; s++) await mouse("mouseMoved", x0 + (dx * s) / 6, y0 + (dy * s) / 6);
      await mouse("mouseReleased", x0 + dx, y0 + dy);
    };
    const rect = (sel: string) => evalJs(`(function(){var r=document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect();return {x:r.left,y:r.top,w:r.width,h:r.height}})()`);

    const errors: string[] = [];
    ws.on("message", (raw) => { const m = JSON.parse(String(raw)); if (m.method === "Runtime.exceptionThrown") errors.push(JSON.stringify(m.params.exceptionDetails.exception?.description ?? m.params)); });
    await cdp("Runtime.enable");
    await cdp("Page.enable");
    await cdp("Page.navigate", { url: `http://127.0.0.1:${port}/__studio` });
    await waitFor(() => true, "load", 10);
    await sleep(1200);
    await evalJs("document.querySelector('.clip') ? 1 : 0").then((v) => assert.equal(v, 1, "clip rendered"));
    await evalJs("studio.toggleSnap()"); // free-form drags so deltas are exact
    const pps = await evalJs("studio.state().pxPerSec");

    // --- drag clip right by 100px ---
    let r = await rect(".clip");
    const startBefore = readMix().tracks[0].clips[0].start;
    await drag(r.x + r.w / 2, r.y + r.h / 2, 100);
    const moved = await waitFor(() => { const s = readMix().tracks[0].clips[0].start; return s !== startBefore ? s : undefined; }, "move written");
    assert.ok(Math.abs(moved - (startBefore + 100 / pps)) < 0.08, `moved to ${moved}, expected ~${startBefore + 100 / pps}`);

    // --- drag clip to the other track (vertical) ---
    await sleep(500);
    r = await rect(".clip");
    await drag(r.x + r.w / 2, r.y + r.h / 2, 0, 130);
    const onBgm = await waitFor(() => readMix().tracks[1].clips.length === 1 && readMix().tracks[1].clips[0], "moved to bgm");
    assert.equal(onBgm.id, "c1");

    // --- trim right edge by -50px ---
    await sleep(500);
    r = await rect(".clip");
    const durBefore = readMix().tracks[1].clips[0].duration;
    await drag(r.x + r.w - 3, r.y + r.h / 2, -50);
    const trimmed = await waitFor(() => { const d = readMix().tracks[1].clips[0].duration; return d !== durBefore ? d : undefined; }, "trim written");
    assert.ok(Math.abs(trimmed - (durBefore - 50 / pps)) < 0.1, `trimmed ${trimmed}`);

    // --- trim left edge: start and in move together ---
    await sleep(500);
    r = await rect(".clip");
    const before = readMix().tracks[1].clips[0];
    await drag(r.x + 3, r.y + r.h / 2, 40);
    const tl = await waitFor(() => { const c = readMix().tracks[1].clips[0]; return c.start !== before.start ? c : undefined; }, "trim-left written");
    assert.ok(tl.start > before.start && tl.in > 0 && Math.abs((tl.start - before.start) - tl.in) < 0.02, JSON.stringify(tl));

    // --- fade-in handle ---
    await sleep(500);
    const fh = await rect(".clip .fade-h[data-mode=fadeIn]");
    await drag(fh.x + fh.w / 2, fh.y + fh.h / 2, 60);
    const fade = await waitFor(() => readMix().tracks[1].clips[0].fadeIn, "fade-in written");
    assert.ok(fade > 0.5, `fadeIn ${fade}`);

    // --- split at playhead, then undo ---
    await sleep(500);
    const snapshot = JSON.stringify(readMix());
    const c = readMix().tracks[1].clips[0];
    await evalJs(`studio.seekTo(${c.start + c.duration / 2})`);
    await rect(".clip").then((rr) => mouse("mousePressed", rr.x + rr.w / 2, rr.y + rr.h / 2).then(() => mouse("mouseReleased", rr.x + rr.w / 2, rr.y + rr.h / 2)));
    await evalJs("studio.split()");
    await waitFor(() => readMix().tracks[1].clips.length === 2, "split written");
    await sleep(400);
    await evalJs("studio.undo()");
    await waitFor(() => readMix().tracks[1].clips.length === 1, "undo applied");
    assert.equal(JSON.stringify(readMix()), snapshot, "undo restores the exact previous mix.json");
    await sleep(400);
    await evalJs("studio.redo()");
    await waitFor(() => readMix().tracks[1].clips.length === 2, "redo applied");

    // --- track controls persist (mute, gain slider, pan slider) ---
    await sleep(400);
    await evalJs("document.querySelector('.track-header[data-track=voice] [data-act=mute]').click()");
    await waitFor(() => readMix().tracks[0].mute === true, "mute persisted");
    await sleep(400);
    await evalJs("(function(){var i=document.querySelector('.track-header[data-track=bgm] input[type=range]');i.value=-9;i.dispatchEvent(new Event('input'));i.dispatchEvent(new Event('change'))})()");
    await waitFor(() => readMix().tracks[1].gainDb === -9, "gain persisted");
    await sleep(400);
    await evalJs("(function(){var i=document.querySelectorAll('.track-header[data-track=bgm] input[type=range]')[1];i.value=0.5;i.dispatchEvent(new Event('input'));i.dispatchEvent(new Event('change'))})()");
    await waitFor(() => readMix().tracks[1].pan === 0.5, "pan persisted");

    // --- automation lane: click adds a point, drag moves it, double-click deletes ---
    await sleep(400);
    await evalJs("document.querySelector('.track-header[data-track=voice] [data-act=auto]').click()");
    await sleep(300);
    const ar = await rect(".lane[data-track=voice] svg.auto-layer");
    await mouse("mouseMoved", ar.x + 200, ar.y + 30);
    await mouse("mousePressed", ar.x + 200, ar.y + 30);
    await mouse("mouseReleased", ar.x + 200, ar.y + 30);
    const kf1 = await waitFor(() => readMix().tracks[0].automation?.gainDb?.[0], "automation point added");
    assert.ok(Math.abs(kf1.t - 200 / pps) < 0.05 && kf1.value > 0, JSON.stringify(kf1));
    await sleep(500);
    await drag(ar.x + 200, ar.y + 30, 100, 40);
    const kf2 = await waitFor(() => { const k = readMix().tracks[0].automation?.gainDb?.[0]; return k && k.t !== kf1.t ? k : undefined; }, "automation point moved");
    assert.ok(Math.abs(kf2.t - 300 / pps) < 0.05 && kf2.value < kf1.value, JSON.stringify(kf2));
    await sleep(500);
    await evalJs("(function(){var c=document.querySelector('.lane[data-track=voice] svg.auto-layer circle');c.dispatchEvent(new MouseEvent('dblclick',{bubbles:true}))})()");
    await waitFor(() => readMix().tracks[0].automation === undefined, "automation point deleted");
    await evalJs("studio.autoView('voice', null)");

    // --- markers: add, region, drag, delete ---
    await sleep(400);
    await evalJs("studio.seekTo(3); studio.marker()");
    await waitFor(() => readMix().markers?.length === 1, "marker added");
    await sleep(500);
    const mr = await rect(".marker");
    await drag(mr.x + 1, mr.y + 5, 80);
    await waitFor(() => readMix().markers[0].t > 3.3, "marker moved");
    await sleep(400);
    await evalJs("studio.del()");
    await waitFor(() => readMix().markers.length === 0, "marker deleted");

    assert.deepEqual(errors, [], "no uncaught page errors");
  } finally {
    ws?.close();
    chrome.kill("SIGKILL");
    studio.kill("SIGTERM");
    fs.rmSync(profile, { recursive: true, force: true });
  }
});
