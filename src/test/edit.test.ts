import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import * as edit from "../core/mixedit.js";
import { checkProject } from "../core/project.js";
import { makeSine, tmpProject, writeMix } from "./helpers.js";

function project() {
  const dir = tmpProject();
  makeSine(path.join(dir, "assets/a.wav"), 300, 6);
  writeMix(dir, { tracks: [{ id: "t", role: "voice" }] });
  return dir;
}
const mix = (dir: string) => JSON.parse(fs.readFileSync(path.join(dir, "mix.json"), "utf-8"));

test("mergePatch: merge, delete with null, replace arrays", () => {
  const r = edit.mergePatch({ a: { b: 1, c: 2 }, arr: [1, 2] }, { a: { b: null, d: 3 }, arr: [9] }) as Record<string, unknown>;
  assert.deepEqual(r, { a: { c: 2, d: 3 }, arr: [9] });
});

test("add/update/move/duplicate/remove clip and track edits write valid mix.json", async () => {
  const dir = project();
  edit.addTrack(dir, { id: "bus", role: "bus" });
  const c = edit.addClip(dir, "t", { src: "assets/a.wav", start: 1 });
  assert.equal(c.id, "a");
  const c2 = edit.addClip(dir, "t", { src: "assets/a.wav", start: 8 });
  assert.equal(c2.id, "a-2");
  edit.updateClip(dir, "a", { gainDb: -6, fadeIn: 0.5 });
  edit.moveClip(dir, "a", { start: 2, trackId: "bus" });
  assert.equal(mix(dir).tracks[1].clips[0].start, 2);
  const d = edit.duplicateClip(dir, "a-2", 20);
  assert.equal(d.start, 20);
  edit.removeClip(dir, "a-2-copy");
  edit.setTrack(dir, "t", { gainDb: -3, output: "bus" });
  edit.setTrack(dir, "t", { output: null });
  assert.equal(mix(dir).tracks[0].output, undefined);
  assert.throws(() => edit.addClip(dir, "t", { src: "assets/missing.wav" }), /not found/);
  assert.throws(() => edit.addClip(dir, "t", { src: "https://x.com/a.wav" }), /External/);
  assert.throws(() => edit.updateClip(dir, "a", { gainDb: 999 }));
  assert.equal(mix(dir).tracks[1].clips[0].gainDb, -6, "invalid patch must not be written");
  edit.setTrack(dir, "t", { output: "bus" });
  assert.throws(() => edit.removeTrack(dir, "bus"), /referenced/);
  edit.setMaster(dir, { loudnorm: { targetI: -14 } });
  assert.equal(mix(dir).master.loudnorm.targetI, -14);
  assert.equal((await checkProject(dir)).ok, true);
});

test("splitClip preserves audio timing across the two halves", async () => {
  const dir = project();
  edit.addClip(dir, "t", { id: "c", src: "assets/a.wav", start: 1, in: 1, duration: 4, fadeIn: 0.2, fadeOut: 0.3 });
  const res = await edit.splitClip(dir, "c", 3);
  assert.deepEqual(res, { left: "c", right: "c-b" });
  const m = mix(dir).tracks[0].clips;
  assert.equal(m[0].duration, 2);
  assert.equal(m[0].fadeOut, undefined);
  assert.equal(m[0].fadeIn, 0.2);
  assert.equal(m[1].start, 3);
  assert.equal(m[1].in, 3);
  assert.equal(m[1].duration, 2);
  assert.equal(m[1].fadeOut, 0.3);
  await assert.rejects(edit.splitClip(dir, "c", 100), /outside clip/);
});

test("markers add/remove", () => {
  const dir = project();
  const m = edit.addMarker(dir, { t: 1, end: 2, label: "A" });
  assert.equal(m.id, "marker-1");
  edit.removeMarker(dir, "marker-1");
  assert.equal(mix(dir).markers.length, 0);
  assert.throws(() => edit.removeMarker(dir, "x"), /not found/);
});

test("MCP server exposes edit + analysis tools and edits mix.json", async () => {
  const dir = project();
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [path.resolve("dist/cli.js"), "mcp", dir],
  });
  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(transport);
  try {
    const tools = (await client.listTools()).tools.map((t) => t.name);
    for (const n of ["add_clip", "split_clip", "set_master", "apply_preset", "analyze_audio", "trim_silence", "detect_beats", "render_stems", "render_regions", "loudness_report", "spectrogram", "render_output"]) {
      assert.ok(tools.includes(n), `missing ${n}`);
    }
    const added = await client.callTool({ name: "add_clip", arguments: { trackId: "t", clip: { src: "assets/a.wav" } } });
    assert.ok(!added.isError);
    const bad = await client.callTool({ name: "add_clip", arguments: { trackId: "nope", clip: { src: "assets/a.wav" } } });
    assert.equal(bad.isError, true);
    const an = await client.callTool({ name: "analyze_audio", arguments: { filePath: "assets/a.wav" } });
    const text = (an.content as Array<{ text: string }>)[0].text;
    assert.ok(JSON.parse(text).peakDb < 0);
    const out = await client.callTool({ name: "render_output", arguments: { outPath: "o.wav", bitDepth: 24 } });
    assert.ok(!out.isError, JSON.stringify(out));
    assert.ok(fs.existsSync(path.join(dir, "o.wav")));
  } finally {
    await client.close();
  }
});
