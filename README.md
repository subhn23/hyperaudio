<p align="center">
  <img src="./assets/logo.svg" alt="Hyperaudio Logo" width="96" height="96" />
</p>

# Hyperaudio

**Code-first multi-track audio editor, mixer, and mastering studio for AI agents and humans.**

Hyperaudio is a 100% local, offline-capable audio production studio modeled on the Hyperframes and Hypercanvas architecture. Every composition is plain-text JSON (`mix.json` + `hyperaudio.json`), rendered deterministically via **FFmpeg**, inspected via waveform timeline snapshots and a live-reloading **Web Studio UI**, and exposed to AI coding agents (`agy`, `claude`, `opencode`) via a **mandatory MCP server** and CLI.

---

## Features (v0.1.0)

- **Plain-Text Source of Truth:** Projects live as `mix.json`, `hyperaudio.json`, and local `assets/`.
- **Multi-Track Mixing & Auto-Ducking:** Place clips across voice, music, SFX, and ambience tracks with `start`, `in`, `duration`, `loop`, `speed`, `fadeIn`, `fadeOut`, `gainDb`, `pan`, EQ, compression, and sidechain ducking (`duck.byTrack`).
- **Loudness & Mastering:** Integrated EBU R128 loudness normalization (`loudnorm`, e.g., `-16 LUFS` / `-14 LUFS`) and brickwall limiter on the master bus.
- **Fast Slicing & Probing:** Seek-slice segments from multi-hour audio files in milliseconds (`hyperaudio slice`) and inspect codec/duration/LUFS (`hyperaudio probe --loudness`).
- **Visual Waveform Snapshots (`hyperaudio snapshot`):** Render multi-track PNG or SVG timeline waveforms for AI agent visual inspection.
- **Mandatory MCP Server (`hyperaudio mcp`):** Stdio MCP server exposing `list_tracks`, `probe_audio`, `check_project`, `snapshot_waveform`, `slice_audio`, and `render_output`.
- **Local Web Studio UI (`hyperaudio preview`):** Interactive multi-track waveform timeline at `http://localhost:4500/__studio` with playhead scrubbing, track Mute/Solo, master DSP preview, and WebSocket live reload.

---

## Quick Start

```bash
# 1. Scaffold a new project
hyperaudio init my-mix

# 2. Slice a 30s music bed from a long source track
hyperaudio slice "../audio/Calm Piano.mp3" -o my-mix/assets/bgm.wav --in 60 --duration 30 --fade-in 1 --fade-out 2

# 3. Validate mix.json & local assets
hyperaudio check my-mix

# 4. Render a waveform timeline PNG for visual inspection
hyperaudio snapshot my-mix

# 5. Start the live Web Studio UI
hyperaudio preview my-mix
# Open http://localhost:4500/__studio

# 6. Render final mastered output
hyperaudio render my-mix -o my-mix/out.mp3 --bitrate 192k
```

---

## CLI Reference

| Command | Description |
| :--- | :--- |
| `hyperaudio init [dir]` | Scaffold a new project (`mix.json`, `hyperaudio.json`, `assets/`) |
| `hyperaudio check [dir]` | Validate `mix.json`, local audio assets, timings, and ducking graph |
| `hyperaudio probe <file>` | Inspect audio duration, codec, sample rate, and `--loudness` (LUFS) |
| `hyperaudio slice <input> -o <out>` | Extract and fade a segment from a long audio file |
| `hyperaudio snapshot [dir]` | Render multi-track waveform PNG/SVG to `.hyperaudio/waveform.png` |
| `hyperaudio render [dir] -o <out>` | Mix & master to WAV, MP3, M4A, FLAC, or OGG |
| `hyperaudio preview [dir]` | Start local Web Studio UI (`--port 4500`) with live reload |
| `hyperaudio mcp [dir]` | Start mandatory stdio MCP server for AI agents |

---

## MCP Integration

```json
{
  "mcpServers": {
    "hyperaudio": {
      "command": "hyperaudio",
      "args": ["mcp"]
    }
  }
}
```
