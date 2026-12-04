---
name: hyperaudio
description: Code-first multi-track audio editor, mixer, and mastering studio (Audacity, Audition, Logic replacement). Use to scaffold, probe, slice, validate, preview, snapshot waveforms, and render multi-track mixes with ducking, EQ, compression, and LUFS loudness normalization via CLI or MCP.
---

# Hyperaudio Skill

Hyperaudio is a local, code-first multi-track audio studio for voiceovers, background music ducking, podcast/clinic audio prep, and mastered audio exports.

## Project Contract
- Entry files: `mix.json` + `hyperaudio.json` + `assets/`
- All audio `src` references must be local files (no external network URLs).
- Tracks define `role` (`voice` | `music` | `sfx` | `ambience`), `gainDb`, `pan`, `mute`, `solo`, optional `eq`, `compressor`, `duck` (`byTrack`), and `clips[]` (`id`, `src`, `start`, `in`, `duration`, `fadeIn`, `fadeOut`, `loop`, `speed`).

## CLI Commands
- `hyperaudio init [dir]` — scaffold a new project
- `hyperaudio probe <file> [--loudness]` — inspect duration, codec, sample rate, and integrated LUFS
- `hyperaudio slice <input> -o <out> --in <sec> --duration <sec> [--fade-in 1] [--fade-out 2]` — extract a clean segment from a long audio file
- `hyperaudio check [dir]` — validate `mix.json`, local audio assets, timings, and ducking graph
- `hyperaudio snapshot [dir] [-o .hyperaudio/waveform.png]` — render multi-track waveform PNG/SVG for visual inspection
- `hyperaudio render [dir] -o <out.wav|mp3|m4a|flac|ogg>` — mix & master with FFmpeg DSP + loudnorm
- `hyperaudio preview [dir]` — start local Web Studio UI (`http://localhost:4500/__studio`)

## MCP Tools (`hyperaudio mcp`)
- `list_tracks` — list tracks, clips, and durations
- `probe_audio` — inspect audio metadata and optional LUFS loudness
- `check_project` — validate `mix.json` and local assets
- `snapshot_waveform` — render multi-track waveform timeline PNG for inspection
- `slice_audio` — extract/fade a segment from a long audio file
- `render_output` — render final mixed/mastered audio output
