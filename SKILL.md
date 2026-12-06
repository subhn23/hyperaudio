---
name: hyperaudio
description: Code-first multi-track audio editor, mixer, and mastering studio (Audacity, Audition, Logic replacement). Use to scaffold, probe, analyze, clean up, slice, validate, preview, snapshot, edit, and render multi-track mixes with buses, ducking, EQ, compression, effects, automation, stems, and LUFS loudness normalization via CLI or MCP.
---

# Hyperaudio Skill

Hyperaudio is a local, code-first multi-track audio studio for voiceovers, background music ducking, podcast/clinic audio prep, and mastered audio exports.

## Project Contract
- Entry files: `mix.json` + `hyperaudio.json` + `assets/`
- All audio `src` references must be local files (no external network URLs).
- **Track**: `id`, `name`, `role` (`voice|music|sfx|ambience|bus`), `gainDb`, `pan`, `mute`, `solo`, `eq`, `compressor`, `duck` (one `{byTrack,...}` or an array for several sidechain sources), `fx[]`, `automation` (`gainDb[]`, `pan[]` keyframes `{t,value}` on mix time), `output` (route into a `bus` track; omit = master), `clips[]`.
- **Clip**: `id`, `src`, `start`, `in`, `duration`, `gainDb`, `pan`, `fadeIn`/`fadeOut` (+ `fadeInCurve`/`fadeOutCurve`: tri, qsin, exp, log, ...), `loop`, `speed` (0.25–4), `eq`, `fx[]`, `crossfade`, `reverse`, `normalizePeakDb`, `removeDc`, `automation.gainDb` (clip-relative keyframes).
- **fx[] types**: `reverb`, `delay`, `chorus`, `flanger`, `phaser`, `pitch` (semitones, independent of speed), `noiseReduction` (afftdn), `rnndn` (RNNoise neural denoise: `{model: "assets/bd.rnnn", mix}`, needs a local `.rnnn` model, see github.com/GregorR/rnnoise-models), `deesser`, `hum` (50/60 Hz notch + harmonics), `gate`, `limiter`, `leveler`. Also available on the master bus.
- **Master**: `gainDb`, `eq`, `compressor`, `fx[]`, `loudnorm` (two-pass, hits `targetI`), `limiter`.
- **Markers**: `markers[]` of `{id, t, end?, label}`; a marker with `end` is a region (chapter) that can be exported on its own.
- Mix-level `sampleRate` / `channels` set defaults; CLI render flags can override.

## CLI Commands
- `hyperaudio init [dir]` — scaffold a project
- `hyperaudio check [dir]` — validate `mix.json`, local assets, timings, bus routing, and ducking graph
- `hyperaudio probe <file> [--loudness]` — duration, codec, sample rate, optional LUFS
- `hyperaudio analyze <file>` — LUFS, true peak, LRA, RMS, peak, clipped samples, DC offset, silence ranges (`--silence-threshold`, `--silence-min`, `--no-loudness`)
- `hyperaudio loudness [dir]` — per-track (pre-master) and final master loudness
- `hyperaudio slice <input> -o <out> --in <sec> --duration <sec> [--fade-in] [--fade-out] [--gain]`
- `hyperaudio trim-silence <input> -o <out> [--threshold -45] [--min-silence 300] [--keep 100] [--mode edges|all]`
- `hyperaudio beats <file> [-o beats.json]` — tempo, beat grid, onsets for syncing Hyperframes cuts
- `hyperaudio preset list | add <voice-clean|podcast|hospital-reel|music-bed|telephone> [dir] [--track id]`
- `hyperaudio snapshot [dir] [--track id] [-o .hyperaudio/waveform.png]` — waveform PNG/SVG
- `hyperaudio spectrogram <file|dir> [--track id] [--scale log] [--color intensity]` — spectrogram PNG
- `hyperaudio render [dir] -o <out>` — mix & master. Flags: `--format`, `--bitrate`, `--bit-depth 16|24|32`, `--no-dither`, `--sample-rate`, `--channels`, `--start/--end`, `--stems` (+`--stems-master`), `--regions`, metadata (`--title --artist --album --year --genre --comment --cover`), `--quiet`. Progress is streamed.
- `hyperaudio batch <root> [--ext wav] [--out-dir dir]` — render every project under a folder
- `hyperaudio preview [dir] [-p 4500]` — Web Studio (`/__studio`)
- `hyperaudio mcp [dir]` — stdio MCP server

## MCP Tools (`hyperaudio mcp`)
- Inspect: `list_tracks`, `probe_audio`, `check_project`, `snapshot_waveform`, `spectrogram`, `loudness_report`, `analyze_audio`, `detect_beats`
- Edit `mix.json` (no hand-editing needed): `add_track`, `set_track`, `remove_track`, `add_clip`, `update_clip`, `move_clip`, `split_clip`, `duplicate_clip`, `remove_clip`, `set_master`, `add_marker`, `remove_marker`
- Repair/prep: `list_presets`, `apply_preset`, `trim_silence`, `slice_audio`
- Export: `render_output`, `render_stems`, `render_regions`

## Recommended Agent Workflow
1. `analyze_audio` each source; `trim_silence` / `apply_preset voice-clean` on voice.
2. Build the mix with edit tools; put music under voice with `duck`.
3. `check_project` → `snapshot_waveform` (inspect PNG) → `loudness_report`.
4. `render_output` (target -16 LUFS for speech, -14 for music/social), verify with `analyze_audio`.
