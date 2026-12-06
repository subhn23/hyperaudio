import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { probeAudioFile } from "../core/project.js";
import { loudnessReport, renderBatch, renderProject, renderRegions, renderStems } from "../core/renderer.js";
import { renderSpectrogram } from "../core/spectrogram.js";
import { renderWaveformSnapshot } from "../core/waveform.js";
import { makeSine, maxVolumeDb, meanVolumeDb, NO_MASTER, tmpProject, writeMix } from "./helpers.js";

function stemProject() {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/voice.wav"), 2000, 2, 0.5);
  makeSine(path.join(dir, "assets/music.wav"), 220, 6, 0.5);
  writeMix(dir, {
    duration: 6,
    master: { loudnorm: { enabled: true, targetI: -16, targetTP: -1.5, targetLRA: 11 }, limiter: { enabled: true, limitDb: -1 } },
    markers: [
      { id: "intro", t: 0, end: 2, label: "Intro" },
      { id: "body", t: 2, end: 5, label: "Body" },
      { t: 5.5, label: "Point" },
    ],
    tracks: [
      { id: "voice", role: "voice", clips: [{ id: "v", src: "assets/voice.wav", start: 1 }] },
      { id: "music", role: "music", duck: { byTrack: "voice", ratio: 20, thresholdDb: -40 }, clips: [{ id: "m", src: "assets/music.wav" }] },
    ],
  });
  return dir;
}

test("stems: per-track files, ducking preserved, no master chain", async () => {
  const dir = stemProject();
  const outDir = path.join(dir, "stems");
  const res = await renderStems({ projectDir: dir, outDir });
  assert.deepEqual(res.stems.map((s) => s.trackId).sort(), ["music", "voice"]);
  const music = path.join(outDir, "music.wav");
  const voice = path.join(outDir, "voice.wav");
  const lp = "lowpass=f=400,lowpass=f=400,lowpass=f=400,lowpass=f=400";
  // music stem contains no voice (2 kHz), but is ducked while the voice plays (1-3 s)
  assert.ok(meanVolumeDb(music, 4.5, 1, undefined, lp) - meanVolumeDb(music, 1.5, 1, undefined, lp) > 6);
  assert.ok(meanVolumeDb(music, 1.5, 1, undefined, "highpass=f=1500,highpass=f=1500,highpass=f=1500") < -70, "voice absent from music stem");
  // voice stem is silent outside the clip
  assert.ok(meanVolumeDb(voice, 4, 1) < -80);
  // no limiter/loudnorm: peak well above the -1 dB master limit target would be possible; check not normalised to -16 LUFS
  const info = await probeAudioFile(music, true);
  assert.ok(info.loudness!.integratedLufs < -20 || info.loudness!.integratedLufs > -12);
});

test("stems for a bus include routed inputs", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 2);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [
      { id: "bus", role: "bus" },
      { id: "t1", output: "bus", clips: [{ id: "c1", src: "assets/a.wav" }] },
    ],
  });
  const res = await renderStems({ projectDir: dir, outDir: path.join(dir, "s") });
  assert.deepEqual(res.stems.map((s) => s.trackId).sort(), ["bus", "t1"]);
  assert.ok(meanVolumeDb(path.join(dir, "s/bus.wav")) > -40);
});

test("region export, range export and metadata tags", async () => {
  const dir = stemProject();
  const res = await renderRegions({ projectDir: dir, outDir: path.join(dir, "regions"), format: "mp3" });
  assert.equal(res.regions.length, 2);
  const body = await probeAudioFile(res.regions[1].outPath);
  assert.ok(Math.abs(body.duration - 3) < 0.15, `body ${body.duration}`);
  const tags = execFileSync("ffprobe", ["-v", "error", "-show_entries", "format_tags=title,track", "-of", "default=nw=1", res.regions[1].outPath], { encoding: "utf-8" });
  assert.match(tags, /title=Body/);

  const out = path.join(dir, "range.wav");
  const r = await renderProject({ projectDir: dir, outPath: out, range: { start: 1, end: 3 }, metadata: { artist: "Tester" } });
  assert.ok(Math.abs(r.duration - 2) < 0.01);
  assert.ok(Math.abs((await probeAudioFile(out)).duration - 2) < 0.05);
});

test("cover art embeds in mp3", async () => {
  const dir = stemProject();
  const cover = path.join(dir, "cover.png");
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=red:s=64x64:d=1", "-frames:v", "1", cover]);
  const out = path.join(dir, "c.mp3");
  await renderProject({ projectDir: dir, outPath: out, coverArt: cover, metadata: { title: "T", album: "A" } });
  const streams = execFileSync("ffprobe", ["-v", "error", "-show_entries", "stream=codec_type", "-of", "csv=p=0", out], { encoding: "utf-8" });
  assert.match(streams, /video/);
  await assert.rejects(renderProject({ projectDir: dir, outPath: out, coverArt: path.join(dir, "missing.png") }), /Cover art not found/);
});

test("batch renders every project folder and reports failures", async () => {
  const root = tmpProject();
  for (const name of ["a", "b"]) {
    const p = path.join(root, name);
    fs.mkdirSync(path.join(p, "assets"), { recursive: true });
    makeSine(path.join(p, "assets/s.wav"), 300, 1);
    writeMix(p, { master: NO_MASTER, tracks: [{ id: "t", clips: [{ id: "c", src: "assets/s.wav" }] }] });
  }
  const bad = path.join(root, "bad");
  fs.mkdirSync(bad);
  writeMix(bad, { tracks: [{ id: "t", clips: [{ id: "c", src: "assets/missing.wav" }] }] });
  const res = await renderBatch(root, { ext: "wav" });
  assert.equal(res.filter((r) => r.ok).length, 2);
  assert.equal(res.find((r) => r.project === "bad")!.ok, false);
  assert.ok(fs.existsSync(path.join(root, "a", "a.wav")));
});

test("loudness report lists tracks and master near target", async () => {
  const dir = stemProject();
  const rep = await loudnessReport(dir);
  assert.deepEqual(rep.tracks.map((t) => t.trackId).sort(), ["music", "voice"]);
  assert.ok(Math.abs(rep.master.finalLufs! - -16) < 1, `final ${rep.master.finalLufs}`);
});

test("spectrogram PNG for a file and for a project track; snapshot with markers", async () => {
  const dir = stemProject();
  const png = await renderSpectrogram({ target: path.join(dir, "assets/music.wav"), outPath: path.join(dir, "spec.png"), width: 400, height: 200 });
  assert.equal(fs.readFileSync(png).subarray(1, 4).toString(), "PNG");
  const png2 = await renderSpectrogram({ target: dir, outPath: path.join(dir, "spec2.png"), trackId: "voice", width: 400, height: 200 });
  assert.ok(fs.statSync(png2).size > 500);

  const snap = await renderWaveformSnapshot({ projectDir: dir, outPath: path.join(dir, "snap.png") });
  assert.ok(fs.statSync(snap).size > 1000);
  const svg = await renderWaveformSnapshot({ projectDir: dir, outPath: path.join(dir, "snap.svg") });
  assert.match(fs.readFileSync(svg, "utf-8"), /Intro/);
  assert.ok(maxVolumeDb(path.join(dir, "assets/music.wav")) < 0);
});
