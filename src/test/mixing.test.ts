import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { buildFxFilters, keyframeExpr } from "../core/dsp.js";
import { checkProject } from "../core/project.js";
import { renderProject } from "../core/renderer.js";
import { estimateFreq, makeSine, maxVolumeDb, meanVolumeDb, NO_MASTER, tmpProject, writeMix } from "./helpers.js";

async function render(dir: string, name = "out.wav") {
  const out = path.join(dir, name);
  await renderProject({ projectDir: dir, outPath: out, dither: false });
  return out;
}

test("bus routing: routed tracks are summed and bus gain applies", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 3);
  const mk = (busGain: number) => ({
    master: NO_MASTER,
    tracks: [
      { id: "bus", role: "bus", gainDb: busGain },
      { id: "t1", output: "bus", clips: [{ id: "c1", src: "assets/a.wav" }] },
      { id: "t2", output: "bus", clips: [{ id: "c2", src: "assets/a.wav" }] },
    ],
  });
  writeMix(dir, mk(0));
  const loud = meanVolumeDb(await render(dir, "a.wav"));
  writeMix(dir, mk(-12));
  const quiet = meanVolumeDb(await render(dir, "b.wav"));
  assert.ok(Math.abs(loud - quiet - 12) < 0.5, `bus gain delta ${loud - quiet}`);
});

test("solo on a routed track keeps its bus audible", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 2);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [
      { id: "bus", role: "bus" },
      { id: "t1", output: "bus", solo: true, clips: [{ id: "c1", src: "assets/a.wav" }] },
      { id: "t2", clips: [{ id: "c2", src: "assets/a.wav" }] },
    ],
  });
  const out = await render(dir);
  assert.ok(meanVolumeDb(out) > -40);
});

test("routing cycle is reported by check", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 1);
  writeMix(dir, {
    tracks: [
      { id: "a", role: "bus", output: "b" },
      { id: "b", role: "bus", output: "a", clips: [{ id: "c", src: "assets/a.wav" }] },
    ],
  });
  const res = await checkProject(dir);
  assert.equal(res.ok, false);
  assert.ok(res.issues.some((i) => /Circular/.test(i.message)));
});

test("multiple sidechain sources duck a track", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/music.wav"), 220, 6, 0.5);
  makeSine(path.join(dir, "assets/v1.wav"), 2000, 2, 0.5);
  makeSine(path.join(dir, "assets/v2.wav"), 3000, 2, 0.5);
  writeMix(dir, {
    master: NO_MASTER,
    duration: 6,
    tracks: [
      { id: "v1", clips: [{ id: "v1c", src: "assets/v1.wav", start: 0.5 }] },
      { id: "v2", clips: [{ id: "v2c", src: "assets/v2.wav", start: 3.5 }] },
      {
        id: "music",
        duck: [{ byTrack: "v1", ratio: 20, thresholdDb: -40 }, { byTrack: "v2", ratio: 20, thresholdDb: -40 }],
        clips: [{ id: "m", src: "assets/music.wav" }],
      },
    ],
  });
  const res = await checkProject(dir);
  assert.equal(res.ok, true, JSON.stringify(res.issues));
  const ducked = await render(dir, "d.wav");
  const lp = "lowpass=f=400,lowpass=f=400,lowpass=f=400,lowpass=f=400"; // isolate the 220 Hz music from the voices
  const free = meanVolumeDb(ducked, 3.0, 0.4, undefined, lp); // no voice active
  const underV1 = meanVolumeDb(ducked, 1.0, 1.0, undefined, lp);
  const underV2 = meanVolumeDb(ducked, 4.0, 1.0, undefined, lp);
  assert.ok(free - underV1 > 6, `v1 duck ${free - underV1}`);
  assert.ok(free - underV2 > 6, `v2 duck ${free - underV2}`);
});

test("gain automation ramps level down", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 6, 0.5);
  writeMix(dir, {
    master: NO_MASTER,
    duration: 6,
    tracks: [{ id: "t", automation: { gainDb: [{ t: 0, value: 0 }, { t: 3, value: -30 }] }, clips: [{ id: "c", src: "assets/a.wav" }] }],
  });
  const out = await render(dir);
  const early = meanVolumeDb(out, 0, 0.5);
  const late = meanVolumeDb(out, 4, 1);
  assert.ok(early - late > 25, `early ${early} late ${late}`);
});

test("clip gain automation", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 4, 0.5);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [{ id: "t", clips: [{ id: "c", src: "assets/a.wav", automation: { gainDb: [{ t: 0, value: -40 }, { t: 2, value: 0 }] } }] }],
  });
  const out = await render(dir);
  assert.ok(meanVolumeDb(out, 3, 1) - meanVolumeDb(out, 0, 0.3) > 25);
});

test("pan automation sweeps left to right", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 6, 0.4);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [{ id: "t", automation: { pan: [{ t: 0, value: -1 }, { t: 5, value: 1 }] }, clips: [{ id: "c", src: "assets/a.wav" }] }],
  });
  const out = await render(dir);
  assert.ok(meanVolumeDb(out, 0, 0.5, 0) - meanVolumeDb(out, 0, 0.5, 1) > 20, "starts left");
  assert.ok(meanVolumeDb(out, 5.2, 0.5, 1) - meanVolumeDb(out, 5.2, 0.5, 0) > 20, "ends right");
});

test("clip pan hard left silences right channel", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 2, 0.4);
  writeMix(dir, { master: NO_MASTER, tracks: [{ id: "t", clips: [{ id: "c", src: "assets/a.wav", pan: -1 }] }] });
  const out = await render(dir);
  assert.ok(meanVolumeDb(out, 0, 1, 0) - meanVolumeDb(out, 0, 1, 1) > 30);
});

test("pitch fx shifts an octave and keeps duration", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 3, 0.4);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [{ id: "t", clips: [{ id: "c", src: "assets/a.wav", fx: [{ type: "pitch", semitones: 12 }] }] }],
  });
  const out = await render(dir);
  const f = estimateFreq(out);
  assert.ok(Math.abs(f - 880) < 25, `freq ${f}`);
});

test("reverse and normalizePeakDb", async () => {
  const dir = tmpProject();
  // ramp: quiet at start, loud at end
  execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-f", "lavfi", "-i", "sine=f=300:d=4", "-af", "volume='t/4*0.5':eval=frame", path.join(dir, "assets/ramp.wav")]);
  writeMix(dir, { master: NO_MASTER, tracks: [{ id: "t", clips: [{ id: "c", src: "assets/ramp.wav", reverse: true }] }] });
  const out = await render(dir);
  assert.ok(meanVolumeDb(out, 0, 0.5) > meanVolumeDb(out, 3.4, 0.5) + 10, "reversed starts loud");

  writeMix(dir, { master: NO_MASTER, tracks: [{ id: "t", clips: [{ id: "c", src: "assets/ramp.wav", normalizePeakDb: -6 }] }] });
  const norm = await render(dir, "n.wav");
  assert.ok(Math.abs(maxVolumeDb(norm) - -6) < 0.6, `peak ${maxVolumeDb(norm)}`);
});

test("crossfade overlaps clips with equal-power curves", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 3, 0.4);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [{ id: "t", clips: [
      { id: "c1", src: "assets/a.wav" },
      { id: "c2", src: "assets/a.wav", start: 2, crossfade: 1, fadeOutCurve: "exp" },
    ] }],
  });
  const res = await checkProject(dir);
  const [c1, c2] = res.tracks[0].clips;
  assert.equal(c1.fadeOut, 1);
  assert.equal(c1.fadeOutCurve, "qsin");
  assert.equal(c2.fadeInCurve, "qsin");
  const out = await render(dir);
  assert.ok(maxVolumeDb(out) < -3);
});

test("all fx types render without ffmpeg errors", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 2, 0.3);
  const fx = [
    { type: "reverb" }, { type: "delay" }, { type: "chorus" }, { type: "flanger" }, { type: "phaser" },
    { type: "pitch", semitones: -3 }, { type: "noiseReduction" }, { type: "deesser" }, { type: "declick" },
    { type: "declip" }, { type: "hum" }, { type: "gate" }, { type: "limiter" }, { type: "leveler" },
  ];
  writeMix(dir, {
    master: { ...NO_MASTER, fx: [{ type: "reverb" }], eq: { highpassHz: 50, bands: [{ frequencyHz: 1000, gainDb: 2, q: 1 }] }, compressor: { enabled: true } },
    tracks: [{ id: "t", fx, clips: [{ id: "c", src: "assets/a.wav", fx, eq: { highpassHz: 60, bands: [] }, removeDc: true }] }],
  });
  const res = await checkProject(dir);
  assert.equal(res.ok, true, JSON.stringify(res.issues));
  await render(dir);
});

test("master EQ high-pass removes a low sine", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/low.wav"), 60, 2, 0.5);
  writeMix(dir, { master: { ...NO_MASTER, eq: { highpassHz: 2000, bands: [] } }, tracks: [{ id: "t", clips: [{ id: "c", src: "assets/low.wav" }] }] });
  const out = await render(dir);
  assert.ok(maxVolumeDb(out) < -30);
});

test("keyframeExpr and fx builders are well-formed", () => {
  assert.equal(keyframeExpr([{ t: 0, value: -3 }]), "-3");
  assert.match(keyframeExpr([{ t: 0, value: 0 }, { t: 2, value: -10 }]), /^if\(lt\(t,0\)/);
  assert.deepEqual(buildFxFilters([{ type: "pitch", semitones: 0 }], 48000), []);
});
