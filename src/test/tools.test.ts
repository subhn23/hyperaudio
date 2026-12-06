import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { analyzeAudio, detectBeats, trimSilence } from "../core/analysis.js";
import { applyPreset, PRESETS } from "../core/presets.js";
import { checkProject, probeAudioFile } from "../core/project.js";
import { renderProject } from "../core/renderer.js";
import { makeSine, tmpProject, writeMix } from "./helpers.js";

function ff(args: string[]) {
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", ...args]);
}

test("analyze reports peak, rms, clipping and silences", async () => {
  const dir = tmpProject();
  // 1s tone, 1s silence, 1s hard-clipped tone
  ff(["-f", "lavfi", "-i", "sine=f=440:d=1", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=1", "-f", "lavfi", "-i", "sine=f=440:d=1",
    "-filter_complex", "[0]volume=0.5[a];[2]volume=40,alimiter=limit=1:level=disabled[c];[a][1][c]concat=n=3:v=0:a=1[o]", "-map", "[o]", path.join(dir, "t.wav")]);
  const res = await analyzeAudio(path.join(dir, "t.wav"));
  assert.ok(res.peakDb > -1, `peak ${res.peakDb}`);
  assert.ok(res.clippedSamples > 0);
  assert.ok(res.loudness && Number.isFinite(res.loudness.integratedLufs));
  assert.equal(res.silences.length >= 1, true);
  assert.ok(Math.abs(res.silences[0].start - 1) < 0.1 && Math.abs(res.silences[0].duration - 1) < 0.15, JSON.stringify(res.silences));
  assert.ok(Math.abs(res.dcOffset[0]) < 0.01);
});

test("trimSilence removes leading/trailing and internal silence", async () => {
  const dir = tmpProject();
  const src = path.join(dir, "gap.wav");
  ff(["-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=1", "-f", "lavfi", "-i", "sine=f=440:d=1", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=1",
    "-f", "lavfi", "-i", "sine=f=440:d=1", "-f", "lavfi", "-i", "anullsrc=r=44100:cl=mono:d=1",
    "-filter_complex", "[1]volume=0.5[b];[3]volume=0.5[d];[0][b][2][d][4]concat=n=5:v=0:a=1[o]", "-map", "[o]", src]);
  const edges = await trimSilence({ inputPath: src, outPath: path.join(dir, "e.wav"), mode: "edges" });
  assert.ok(edges.inputDuration > 4.9);
  assert.ok(edges.outputDuration > 2.9 && edges.outputDuration < 3.5, `edges ${edges.outputDuration}`);
  const all = await trimSilence({ inputPath: src, outPath: path.join(dir, "a.wav"), mode: "all" });
  assert.ok(all.outputDuration > 1.9 && all.outputDuration < 2.7, `all ${all.outputDuration}`);
});

test("detectBeats finds ~120 BPM on a click track", async () => {
  const dir = tmpProject();
  const f = path.join(dir, "click.wav");
  ff(["-f", "lavfi", "-i", "aevalsrc=0.8*sin(2*PI*1500*t)*lt(mod(t\\,0.5)\\,0.03):d=12:s=22050", f]);
  const res = await detectBeats(f);
  assert.ok(Math.abs(res.bpm - 120) < 3, `bpm ${res.bpm}`);
  assert.ok(res.onsets.length >= 20, `onsets ${res.onsets.length}`);
  assert.ok(res.beats.length >= 20);
  const d = res.beats[3] - res.beats[2];
  assert.ok(Math.abs(d - 0.5) < 0.03);
});

test("presets validate, apply and render", async () => {
  for (const name of Object.keys(PRESETS)) {
    const dir = tmpProject();
    makeSine(path.join(dir, "assets/v.wav"), 300, 2);
    makeSine(path.join(dir, "assets/m.wav"), 200, 2);
    writeMix(dir, {
      duration: 2,
      tracks: [
        { id: "v", role: "voice", clips: [{ id: "v1", src: "assets/v.wav" }] },
        { id: "m", role: "music", clips: [{ id: "m1", src: "assets/m.wav" }] },
      ],
    });
    const res = applyPreset(dir, name, PRESETS[name].role ? {} : { trackId: "v" });
    assert.equal(res.preset, name);
    const check = await checkProject(dir);
    assert.equal(check.ok, true, `${name}: ${JSON.stringify(check.issues)}`);
    const out = path.join(dir, "o.wav");
    await renderProject({ projectDir: dir, outPath: out });
    assert.ok((await probeAudioFile(out)).duration > 1.5, name);
  }
});

test("preset fx merge replaces same type and keeps others; unknown preset errors", () => {
  const dir = tmpProject();
  writeMix(dir, { tracks: [{ id: "v", role: "voice", fx: [{ type: "reverb" }, { type: "noiseReduction", reductionDb: 3 }] }] });
  applyPreset(dir, "voice-clean");
  const mix = JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8"));
  const nr = mix.tracks[0].fx.filter((f: { type: string }) => f.type === "noiseReduction");
  assert.equal(nr.length, 1);
  assert.equal(nr[0].reductionDb, 12);
  assert.ok(mix.tracks[0].fx.some((f: { type: string }) => f.type === "reverb"));
  assert.throws(() => applyPreset(dir, "nope"), /Unknown preset/);
});
