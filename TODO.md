# Hyperaudio — Implementation TODO

Legend: `[ ]` todo · `[x]` done. Work top to bottom; each item is built, type-checked (`npm run build`) and smoke-tested with generated audio before it is ticked.

## Phase 0 — Foundations
- [x] Add a test harness (`npm test`, node:test) with a generated-sine fixture helper
- [x] Add `.gitignore` coverage for `dist/` check, `.hyperaudio/`

## Phase 1 — Correctness fixes (existing features)
- [x] 1.1 Two-pass `loudnorm` (measure, then linear apply with measured values) so LUFS target is actually hit
- [x] 1.2 True constant-power pan law (and mono-safe handling)
- [x] 1.3 Output bit depth: 16/24/32-bit WAV (`--bit-depth`), optional dither
- [x] 1.4 Output sample rate / channel override on render (`--sample-rate`, `--channels`)
- [x] 1.5 Render progress reporting (parse ffmpeg `-progress`) in CLI and MCP
- [x] 1.6 Fix MCP `probe_audio` path resolution consistency
- [x] 1.7 Widen clip `speed` range (chain atempo; 0.25–4)

## Phase 2 — Mixing engine
- [x] 2.1 Bus tracks: `role: "bus"` with `output` routing (track → bus → master) and bus effects
- [x] 2.2 Master bus EQ and compressor
- [x] 2.3 Per-clip pan, EQ and crossfade (`fadeIn`/`fadeOut` curve shape: tri, qsin, exp, log…)
- [x] 2.4 Multiple sidechain sources for ducking (`duck` accepts array)
- [x] 2.5 Keyframed automation for track/clip gain and pan (`automation` curves)
- [x] 2.6 Pitch shift (independent of speed)
- [x] 2.7 Reverb, delay/echo, chorus, flanger, phaser effects (`fx[]` chain per track)
- [x] 2.8 Reverse, normalize-peak, DC offset removal per clip

## Phase 3 — Repair & voice cleanup (roadmap v2)
- [x] 3.1 Noise reduction (`afftdn`) with noise-floor param
- [x] 3.2 De-esser
- [x] 3.3 Silence trim/removal (`hyperaudio trim-silence` CLI + MCP; offline file op because it changes clip length)
- [x] 3.4 Hum removal (notch 50/60 Hz + harmonics)
- [x] 3.5 Click/pop removal (`adeclick`, `adeclip`)
- [x] 3.6 Presets: `hyperaudio preset add voice-clean|podcast|hospital-reel|music-bed`
- [x] 3.7 Beat/onset marker export to JSON

## Phase 4 — Analysis & metering
- [x] 4.1 `hyperaudio analyze` : LUFS, true peak, LRA, RMS, peak, clipping count, DC offset, silence ranges
- [x] 4.2 Spectrogram PNG snapshot (`showspectrumpic`)
- [x] 4.3 Per-track and master loudness report in `check`/MCP
- [x] 4.4 Markers/regions in `mix.json` (`markers[]`) exposed in snapshot and Studio

## Phase 5 — Export
- [x] 5.1 Stem export (`--stems`) per track/bus
- [x] 5.2 Batch render across `projects/`
- [x] 5.3 Metadata tags on export (title, artist, album, cover art)
- [x] 5.4 Region/chapter export

## Phase 6 — MCP / agent surface
- [x] 6.1 Edit tools: `add_track`, `add_clip`, `update_clip`, `remove_clip`, `set_track`, `set_master`
- [x] 6.2 `apply_preset`, `analyze_audio`, `trim_silence`, `detect_beats` tools
- [x] 6.3 Update `SKILL.md` and README for all new features

## Phase 7 — Studio UI
- [x] 7.1 Realtime preview parity: pan, fades, loop, pitch-correct speed, EQ, compressor, master gain
- [x] 7.2 Studio write API (`POST /__api/mix` with schema validation, atomic write)
- [x] 7.3 Drag-to-move and trim clips, drag fade handles → write back to `mix.json`
- [x] 7.4 Split clip at playhead, delete, duplicate
- [x] 7.5 Persist mute/solo/gain/pan from track header controls
- [x] 7.6 Undo/redo
- [x] 7.7 Level meters and master loudness display
- [x] 7.8 Spectrogram view toggle
- [x] 7.9 Marker UI

## Phase 8 — Quality
- [x] 8.1 Unit tests for dsp plan builder, schema, check
- [x] 8.2 Integration tests: render fixtures, assert LUFS/duration
- [x] 8.3 Studio server path-traversal and input hardening review
- [x] 8.4 Update ROADMAP.md to reflect actual status

## Out of scope (documented non-goals for a code-first FFmpeg tool)
Live recording, MIDI/instruments, VST/AU plugin hosting, video sync round-trips.
