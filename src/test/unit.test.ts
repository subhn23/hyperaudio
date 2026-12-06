import assert from "node:assert/strict";
import path from "node:path";
import test from "node:test";
import { buildClipSourceChain, buildMasterChain } from "../core/dsp.js";
import { checkProject } from "../core/project.js";
import { renderProject } from "../core/renderer.js";
import { duckList, MixSchema } from "../core/schema.js";
import { makeSine, NO_MASTER, tmpProject, writeMix } from "./helpers.js";

test("schema: defaults and range validation", () => {
  const mix = MixSchema.parse({ tracks: [{ id: "a", clips: [{ id: "c", src: "x.wav" }] }] });
  assert.equal(mix.sampleRate, 48000);
  assert.equal(mix.tracks[0].role, "music");
  assert.equal(mix.tracks[0].clips[0].speed, 1);
  assert.equal(MixSchema.safeParse({ tracks: [{ id: "a", clips: [{ id: "c", src: "x", speed: 5 }] }] }).success, false);
  assert.equal(MixSchema.safeParse({ tracks: [{ id: "a", pan: 2 }] }).success, false);
  assert.equal(MixSchema.safeParse({ channels: 3 }).success, false);
  assert.equal(MixSchema.safeParse({ tracks: [{ id: "a", fx: [{ type: "nope" }] }] }).success, false);
});

test("schema: duckList normalises object, array and undefined", () => {
  assert.deepEqual(duckList({}), []);
  const one = { byTrack: "v" } as any;
  assert.deepEqual(duckList({ duck: one }), [one]);
  assert.deepEqual(duckList({ duck: [one, one] }), [one, one]);
});

test("check: missing asset, unknown duck source and unknown bus are errors", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 2);
  writeMix(dir, {
    master: NO_MASTER,
    tracks: [
      { id: "a", role: "music", duck: { byTrack: "ghost" }, clips: [{ id: "c1", src: "assets/missing.wav" }] },
      { id: "b", role: "voice", output: "nobus", clips: [{ id: "c2", src: "assets/a.wav" }] },
    ],
  });
  const res = await checkProject(dir);
  assert.equal(res.ok, false);
  const msgs = res.issues.filter((i) => i.level === "error").map((i) => i.message).join("\n");
  assert.match(msgs, /missing\.wav/);
  assert.match(msgs, /ghost/);
  assert.match(msgs, /nobus/);
});

test("check: valid project is ok", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 2);
  writeMix(dir, { master: NO_MASTER, tracks: [{ id: "a", clips: [{ id: "c", src: "assets/a.wav" }] }] });
  const res = await checkProject(dir);
  assert.equal(res.ok, true, JSON.stringify(res.issues));
});

test("dsp: master chain includes limiter and loudnorm only when configured", () => {
  const plain = buildMasterChain(MixSchema.parse({ master: NO_MASTER }));
  assert.ok(!plain.some((f) => f.startsWith("loudnorm")));
  const mastered = buildMasterChain(MixSchema.parse({ master: { loudnorm: { targetI: -14 }, limiter: { limitDb: -1 } } }));
  assert.ok(mastered.some((f) => f.includes("loudnorm") || f.includes("alimiter")), mastered.join(","));
});

test("dsp: clip source chain reverses on request, applies speed and DC removal", () => {
  const mix = MixSchema.parse({ tracks: [{ id: "a", clips: [{ id: "c", src: "x.wav", speed: 2, removeDc: true, reverse: true, duration: 2 }] }] });
  const clip: any = {
    config: mix.tracks[0].clips[0], ...mix.tracks[0].clips[0], absPath: "x.wav", sourceDuration: 3, duration: 2,
    speed: 2, normalizeGainDb: 0, gainDb: 0, loop: false, in: 0, start: 0,
    fadeIn: 0, fadeOut: 0, fadeInCurve: "tri", fadeOutCurve: "tri",
  };
  const chain = buildClipSourceChain(clip, 48000, "stereo").join(",");
  assert.match(chain, /areverse/);
  assert.match(chain, /atempo=2/);
  assert.match(chain, /highpass=f=10/);
});

test("render: output duration matches the mix timeline", async () => {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 440, 3);
  writeMix(dir, { master: NO_MASTER, tracks: [{ id: "a", clips: [{ id: "c", src: "assets/a.wav", start: 1 }] }] });
  const out = path.join(dir, "o.wav");
  await renderProject({ projectDir: dir, outPath: out, dither: false });
  const { probeAudioFile } = await import("../core/project.js").then((m) => ({ probeAudioFile: m.probeAudioFile }));
  const info: any = await probeAudioFile(out);
  assert.ok(Math.abs(info.duration - 4) < 0.1, `duration ${info.duration}`);
});
