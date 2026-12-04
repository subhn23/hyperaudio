import path from "node:path";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { checkProject, probeAudioFile, resolveProjectDir } from "../core/project.js";
import { renderProject, sliceAudioFile } from "../core/renderer.js";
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
    },
    async ({ filePath, loudness }) => {
      const target = defaultProjectDir
        ? path.resolve(resolveProjectDir(defaultProjectDir), filePath)
        : path.resolve(filePath);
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
    },
    async ({ inputPath, outPath, inSec, durationSec, fadeInSec, fadeOutSec, gainDb }) => {
      const base = resolveProjectDir(defaultProjectDir);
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
    },
    async ({ projectDir, outPath, bitrate }) => {
      const dir = resolveProjectDir(projectDir ?? defaultProjectDir);
      const res = await renderProject({
        projectDir: dir,
        outPath: path.resolve(dir, outPath),
        bitrate,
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

  const transport = new StdioServerTransport();
  await server.connect(transport);
}
