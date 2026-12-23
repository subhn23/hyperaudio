import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { checkProject, probeAudioFile, resolveProjectDir } from "../core/project.js";
import { analyzeAudio, detectBeats, trimSilence } from "../core/analysis.js";
import * as edit from "../core/mixedit.js";
import { applyPreset, PRESETS } from "../core/presets.js";
import { loudnessReport, renderProject, renderRegions, renderStems, sliceAudioFile } from "../core/renderer.js";
import { renderSpectrogram } from "../core/spectrogram.js";
import { renderWaveformSnapshot } from "../core/waveform.js";

export async function startMcpServer(defaultProjectDir?: string): Promise<void> {
  const server = new McpServer({
    name: "hyperaudio",
    version: "0.1.0",
  });

  server.tool(
    "list_tracks",
    "List all tracks, clips, durations, and mix settings in a Hyperaudio project",
    {
      projectDir: z.string().optional().describe("Path to the Hyperaudio project directory"),
    },
    async ({ projectDir }) => {
      const dir = resolveProjectDir(projectDir ?? defaultProjectDir);
      const result = await checkProject(dir);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(
              {
                projectDir: dir,
                duration: result.duration,
                tracks: result.tracks,
              },
              null,
              2
            ),
          },
        ],
      };
    }
  );

  server.tool(
    "probe_audio",
    "Inspect an audio file's duration, sample rate, channels, codec, and optional LUFS loudness",
    {
      filePath: z.string().describe("Path to the audio file"),
      loudness: z.boolean().optional().describe("Measure integrated LUFS and true peak (slower)"),
      projectDir: z.string().optional().describe("Relative paths resolve against this project directory"),
    },
    async ({ filePath, loudness, projectDir }) => {
      const target = path.resolve(resolveProjectDir(projectDir ?? defaultProjectDir), filePath);
      const info = await probeAudioFile(target, Boolean(loudness));
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(info, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "check_project",
    "Validate a Hyperaudio mix.json project, local audio assets, timings, and ducking graph",
    {
      projectDir: z.string().optional().describe("Path to the Hyperaudio project directory"),
    },
    async ({ projectDir }) => {
      const dir = resolveProjectDir(projectDir ?? defaultProjectDir);
      const result = await checkProject(dir);
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(result, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "snapshot_waveform",
    "Render a multi-track waveform timeline PNG (or SVG) snapshot for visual inspection",
    {
      projectDir: z.string().optional().describe("Path to the Hyperaudio project directory"),
      trackId: z.string().optional().describe("Optional single track ID to inspect"),
      outPath: z.string().optional().describe("Output PNG or SVG path"),
    },
    async ({ projectDir, trackId, outPath }) => {
      const dir = resolveProjectDir(projectDir ?? defaultProjectDir);
      const targetOut = outPath
        ? path.resolve(dir, outPath)
        : path.join(dir, ".hyperaudio", "waveform.png");
      const saved = await renderWaveformSnapshot({
        projectDir: dir,
        outPath: targetOut,
        trackId,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify({ snapshot: saved }, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "slice_audio",
    "Extract and fade a segment from a long audio file into a local project asset",
    {
      inputPath: z.string().describe("Source audio file path"),
      outPath: z.string().describe("Destination audio file path (.wav, .mp3, .m4a, .flac)"),
      inSec: z.number().min(0).optional().describe("Start offset in seconds"),
      durationSec: z.number().positive().optional().describe("Duration to extract in seconds"),
      fadeInSec: z.number().min(0).optional().describe("Fade-in duration in seconds"),
      fadeOutSec: z.number().min(0).optional().describe("Fade-out duration in seconds"),
      gainDb: z.number().min(-60).max(24).optional().describe("Optional gain adjustment in dB"),
      projectDir: z.string().optional().describe("Relative paths resolve against this project directory"),
    },
    async ({ inputPath, outPath, inSec, durationSec, fadeInSec, fadeOutSec, gainDb, projectDir }) => {
      const base = resolveProjectDir(projectDir ?? defaultProjectDir);
      const res = await sliceAudioFile({
        inputPath: path.resolve(base, inputPath),
        outPath: path.resolve(base, outPath),
        inSec,
        durationSec,
        fadeInSec,
        fadeOutSec,
        gainDb,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(res, null, 2),
          },
        ],
      };
    }
  );

  server.tool(
    "render_output",
    "Render a Hyperaudio mix project to WAV, MP3, M4A/AAC, FLAC, or OGG with DSP & loudness normalization",
    {
      projectDir: z.string().optional().describe("Path to the Hyperaudio project directory"),
      outPath: z.string().describe("Output audio path (.wav, .mp3, .m4a, .flac, .ogg)"),
      bitrate: z.string().optional().describe("Bitrate for lossy formats (e.g. 192k, 320k)"),
      bitDepth: z.union([z.literal(16), z.literal(24), z.literal(32)]).optional().describe("PCM bit depth for wav/flac"),
      sampleRate: z.number().int().min(8000).max(192000).optional().describe("Override output sample rate"),
      channels: z.union([z.literal(1), z.literal(2)]).optional().describe("Override output channel count"),
      startSec: z.number().min(0).optional().describe("Export only from this mix time"),
      endSec: z.number().positive().optional().describe("Export only until this mix time"),
      metadata: z.record(z.string(), z.string()).optional().describe("Tags: title, artist, album, date, genre, comment"),
      coverArt: z.string().optional().describe("Cover art image path (mp3/m4a/flac)"),
    },
    async ({ projectDir, outPath, bitrate, bitDepth, sampleRate, channels, startSec, endSec, metadata, coverArt }) => {
      const dir = resolveProjectDir(projectDir ?? defaultProjectDir);
      const res = await renderProject({
        projectDir: dir,
        outPath: path.resolve(dir, outPath),
        bitrate,
        bitDepth,
        sampleRate,
        channels,
        metadata,
        coverArt: coverArt ? path.resolve(dir, coverArt) : undefined,
        range:
          startSec !== undefined || endSec !== undefined
            ? { start: startSec ?? 0, end: endSec ?? Number.MAX_SAFE_INTEGER }
            : undefined,
      });
      return {
        content: [
          {
            type: "text",
            text: JSON.stringify(res, null, 2),
          },
        ],
      };
    }
  );

  // ---- helpers ------------------------------------------------------------------------
  const json = (v: unknown) => ({ content: [{ type: "text" as const, text: JSON.stringify(v, null, 2) }] });
  const dirOf = (projectDir?: string) => resolveProjectDir(projectDir ?? defaultProjectDir);
  const pd = z.string().optional().describe("Path to the Hyperaudio project directory");
  const obj = z.record(z.string(), z.any());
  const guard = <A, R>(fn: (a: A) => Promise<R> | R) => async (a: A) => {
    try {
      return json(await fn(a));
    } catch (err) {
      return { isError: true, content: [{ type: "text" as const, text: (err as Error).message }] };
    }
  };

  // ---- mix editing ----------------------------------------------------------------------
  server.tool(
    "add_track",
    "Add a track or bus (role: voice|music|sfx|ambience|bus). Fields: id, name, role, gainDb, pan, eq, compressor, duck, fx[], automation, output (bus id)",
    { projectDir: pd, track: obj.describe("Track object; see SKILL.md for the schema") },
    guard(({ projectDir, track }) => edit.addTrack(dirOf(projectDir), track))
  );
  server.tool(
    "set_track",
    "Update a track with a JSON merge patch (objects merge, null deletes a key, arrays replace)",
    { projectDir: pd, trackId: z.string(), patch: obj },
    guard(({ projectDir, trackId, patch }) => edit.setTrack(dirOf(projectDir), trackId, patch))
  );
  server.tool(
    "remove_track",
    "Remove a track (fails if another track routes to it or ducks by it)",
    { projectDir: pd, trackId: z.string() },
    guard(({ projectDir, trackId }) => (edit.removeTrack(dirOf(projectDir), trackId), { removed: trackId }))
  );
  server.tool(
    "add_clip",
    "Add an audio clip to a track. Fields: src (local file), start, in, duration, gainDb, fadeIn, fadeOut, loop, speed, pan, eq, fx[], reverse, normalizePeakDb, removeDc, crossfade, automation",
    { projectDir: pd, trackId: z.string(), clip: obj },
    guard(({ projectDir, trackId, clip }) => edit.addClip(dirOf(projectDir), trackId, clip))
  );
  server.tool(
    "update_clip",
    "Update a clip with a JSON merge patch",
    { projectDir: pd, clipId: z.string(), patch: obj },
    guard(({ projectDir, clipId, patch }) => edit.updateClip(dirOf(projectDir), clipId, patch))
  );
  server.tool(
    "move_clip",
    "Move a clip to a new start time and/or another track",
    { projectDir: pd, clipId: z.string(), start: z.number().min(0).optional(), trackId: z.string().optional() },
    guard(({ projectDir, clipId, start, trackId }) => edit.moveClip(dirOf(projectDir), clipId, { start, trackId }))
  );
  server.tool(
    "split_clip",
    "Split a clip in two at a mix-timeline time (seconds)",
    { projectDir: pd, clipId: z.string(), at: z.number().min(0) },
    guard(({ projectDir, clipId, at }) => edit.splitClip(dirOf(projectDir), clipId, at))
  );
  server.tool(
    "duplicate_clip",
    "Duplicate a clip (optionally at a new start time)",
    { projectDir: pd, clipId: z.string(), start: z.number().min(0).optional() },
    guard(({ projectDir, clipId, start }) => edit.duplicateClip(dirOf(projectDir), clipId, start))
  );
  server.tool(
    "remove_clip",
    "Delete a clip",
    { projectDir: pd, clipId: z.string() },
    guard(({ projectDir, clipId }) => (edit.removeClip(dirOf(projectDir), clipId), { removed: clipId }))
  );
  server.tool(
    "set_master",
    "Update the master bus (gainDb, eq, compressor, fx[], loudnorm, limiter) with a JSON merge patch",
    { projectDir: pd, patch: obj },
    guard(({ projectDir, patch }) => edit.setMaster(dirOf(projectDir), patch))
  );
  server.tool(
    "add_marker",
    "Add a marker (t) or region (t + end) with a label; regions can be exported with render_regions",
    { projectDir: pd, marker: z.object({ id: z.string().optional(), t: z.number().min(0), end: z.number().min(0).optional(), label: z.string().optional() }) },
    guard(({ projectDir, marker }) => edit.addMarker(dirOf(projectDir), marker))
  );
  server.tool(
    "remove_marker",
    "Remove a marker/region by id",
    { projectDir: pd, markerId: z.string() },
    guard(({ projectDir, markerId }) => (edit.removeMarker(dirOf(projectDir), markerId), { removed: markerId }))
  );

  // ---- presets, repair, analysis ----------------------------------------------------------
  server.tool(
    "list_presets",
    "List built-in voice/mastering presets",
    {},
    guard(() => Object.entries(PRESETS).map(([name, p]) => ({ name, description: p.description, role: p.role })))
  );
  server.tool(
    "apply_preset",
    "Apply a preset (voice-clean, podcast, hospital-reel, music-bed, telephone) to a track and/or the master bus",
    { projectDir: pd, preset: z.string(), trackId: z.string().optional() },
    guard(({ projectDir, preset, trackId }) => applyPreset(dirOf(projectDir), preset, { trackId }))
  );
  server.tool(
    "analyze_audio",
    "Analyze a file: LUFS, true peak, LRA, peak/RMS, DC offset, clipped samples, silence ranges",
    { filePath: z.string(), projectDir: pd, silenceThresholdDb: z.number().optional(), silenceMinSec: z.number().optional() },
    guard(({ filePath, projectDir, silenceThresholdDb, silenceMinSec }) =>
      analyzeAudio(path.resolve(dirOf(projectDir), filePath), { silenceThresholdDb, silenceMinSec })
    )
  );
  server.tool(
    "trim_silence",
    "Remove leading/trailing (mode edges) or all long (mode all) silences into a new file",
    {
      inputPath: z.string(),
      outPath: z.string(),
      projectDir: pd,
      thresholdDb: z.number().optional(),
      minSilenceMs: z.number().optional(),
      keepMs: z.number().optional(),
      mode: z.enum(["edges", "all"]).optional(),
    },
    guard(({ inputPath, outPath, projectDir, ...rest }) => {
      const base = dirOf(projectDir);
      return trimSilence({ inputPath: path.resolve(base, inputPath), outPath: path.resolve(base, outPath), ...rest });
    })
  );
  server.tool(
    "detect_beats",
    "Detect tempo, beat grid and onset times (seconds) of a file for syncing video cuts",
    { filePath: z.string(), projectDir: pd },
    guard(({ filePath, projectDir }) => detectBeats(path.resolve(dirOf(projectDir), filePath)))
  );
  server.tool(
    "loudness_report",
    "Per-track (pre-master) and final master loudness (LUFS / true peak)",
    { projectDir: pd },
    guard(({ projectDir }) => loudnessReport(dirOf(projectDir)))
  );
  server.tool(
    "spectrogram",
    "Render a spectrogram PNG of an audio file or of the project mix / one track",
    { target: z.string().optional().describe("Audio file or project dir (default: project)"), trackId: z.string().optional(), outPath: z.string().optional(), projectDir: pd },
    guard(async ({ target, trackId, outPath, projectDir }) => {
      const dir = dirOf(projectDir);
      const saved = await renderSpectrogram({
        target: target ? path.resolve(dir, target) : dir,
        trackId,
        outPath: outPath ? path.resolve(dir, outPath) : path.join(dir, ".hyperaudio", "spectrogram.png"),
      });
      return { spectrogram: saved };
    })
  );
  server.tool(
    "render_stems",
    "Export each track/bus as its own stem file (pre-master unless withMaster)",
    { projectDir: pd, outDir: z.string(), format: z.enum(["wav", "mp3", "m4a", "flac", "ogg"]).optional(), withMaster: z.boolean().optional(), trackIds: z.array(z.string()).optional() },
    guard(({ projectDir, outDir, format, withMaster, trackIds }) => {
      const dir = dirOf(projectDir);
      return renderStems({ projectDir: dir, outDir: path.resolve(dir, outDir), format, withMaster, trackIds });
    })
  );
  server.tool(
    "render_regions",
    "Export each marker region (marker with `end`) as its own file with title/track tags",
    { projectDir: pd, outDir: z.string(), format: z.enum(["wav", "mp3", "m4a", "flac", "ogg"]).optional() },
    guard(({ projectDir, outDir, format }) => {
      const dir = dirOf(projectDir);
      return renderRegions({ projectDir: dir, outDir: path.resolve(dir, outDir), format });
    })
  );

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
