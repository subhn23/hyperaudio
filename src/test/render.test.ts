import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { panGains } from "../core/dsp.js";
import { probeAudioFile } from "../core/project.js";
import { renderProject } from "../core/renderer.js";
import { makeSine, tmpProject, writeMix } from "./helpers.js";

function basicProject() {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 6);
  writeMix(dir, {
    version: "1.0",
    duration: 6,
    master: { gainDb: 0, loudnorm: { enabled: true, targetI: -16, targetTP: -1.5, targetLRA: 11 }, limiter: { enabled: true, limitDb: -1 } },
    tracks: [{ id: "t", role: "voice", clips: [{ id: "c", src: "assets/a.wav" }] }],
  });
  return dir;
}

test("constant-power pan: centre unity, equal power across field", () => {
  const c = panGains(0);
  assert.ok(Math.abs(c.left - 1) < 1e-9 && Math.abs(c.right - 1) < 1e-9);
  for (const p of [-1, -0.5, 0.3, 1]) {
    const g = panGains(p);
    assert.ok(Math.abs(g.left ** 2 + g.right ** 2 - 2) < 1e-9);
  }
});

test("two-pass loudnorm lands within 0.5 LU of target", async () => {
  const dir = basicProject();
  const out = path.join(dir, "out.wav");
  await renderProject({ projectDir: dir, outPath: out });
  const info = await probeAudioFile(out, true);
  assert.ok(Math.abs(info.loudness!.integratedLufs - -16) < 0.5, `got ${info.loudness!.integratedLufs}`);
});

test("24-bit wav and sample-rate/channel override", async () => {
  const dir = basicProject();
  const out = path.join(dir, "o24.wav");
  const res = await renderProject({ projectDir: dir, outPath: out, bitDepth: 24, sampleRate: 44100, channels: 1 });
  const info = await probeAudioFile(out);
  assert.equal(info.codec, "pcm_s24le");
  assert.equal(info.sampleRate, 44100);
  assert.equal(info.channels, 1);
  assert.equal(res.bitDepth, 24);
});

test("progress callback reaches 1", async () => {
  const dir = basicProject();
  let last = 0;
  await renderProject({ projectDir: dir, outPath: path.join(dir, "p.wav"), onProgress: (p) => (last = p.fraction) });
  assert.equal(last, 1);
});

test("speed 0.25 and 4 render with expected duration", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 4);
  writeMix(dir, {
    master: { loudnorm: { enabled: false }, limiter: { enabled: false } },
    tracks: [{ id: "t", clips: [{ id: "slow", src: "assets/a.wav", speed: 0.25, duration: 2 }, { id: "fast", src: "assets/a.wav", start: 2, speed: 4 }] }],
  });
  const out = path.join(dir, "s.wav");
  const res = await renderProject({ projectDir: dir, outPath: out });
  assert.ok(res.duration >= 2.9 && res.duration <= 3.2, `duration ${res.duration}`);
});
