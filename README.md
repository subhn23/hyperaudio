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
- **Mixing Engine:** Bus tracks with routing (track → bus → master), master EQ/compressor/FX, multiple sidechain ducking sources, keyframed gain/pan automation, per-clip pan/EQ/crossfade/fade curves, speed 0.25–4×, independent pitch shift, reverse, peak-normalize, DC removal.
- **Effects:** reverb, delay, chorus, flanger, phaser, pitch, gate, limiter, leveler (`fx[]` chains on clips, tracks, and master).
- **Repair & Voice Cleanup:** noise reduction, de-esser, hum removal, click/pop removal, silence trimming, and presets (`voice-clean`, `podcast`, `hospital-reel`, `music-bed`, `telephone`).
- **Analysis:** LUFS / true peak / LRA / RMS / clipping / DC offset / silence ranges, per-track loudness report, spectrogram PNGs, beat & onset detection to JSON.
- **Export:** two-pass loudnorm, 16/24/32-bit WAV with dither, sample-rate/channel override, render progress, stems, marker-region/chapter export, metadata tags + cover art, batch render across projects.
- **Mandatory MCP Server (`hyperaudio mcp`):** Stdio MCP server with inspect, edit (`add_track`, `add_clip`, `split_clip`, `set_master`, markers, ...), repair, and export tools. See `SKILL.md` for the full list.
- **Local Web Studio UI (`hyperaudio preview`):** Interactive multi-track waveform timeline at `http://localhost:4500/__studio` with playhead scrubbing, track Mute/Solo, drag/trim/fade editing, undo/redo, markers, gain/pan automation lanes (`A` button), master DSP preview, and WebSocket live reload.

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
| `hyperaudio analyze <file>` | LUFS, true peak, LRA, RMS, clipping, DC offset, silence ranges |
| `hyperaudio loudness [dir]` | Per-track and master loudness report |
| `hyperaudio trim-silence <input> -o <out>` | Remove leading/trailing or all long silences |
| `hyperaudio beats <file>` | Tempo, beat grid and onsets as JSON |
| `hyperaudio preset list \| add <name> [dir]` | Apply voice/mastering presets |
| `hyperaudio spectrogram <file\|dir>` | Spectrogram PNG |
| `hyperaudio render [dir] -o <out>` | Mix & master to WAV, MP3, M4A, FLAC, or OGG (`--bit-depth`, `--sample-rate`, `--channels`, `--stems`, `--regions`, metadata flags) |
| `hyperaudio batch <root>` | Render every project under a folder |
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
