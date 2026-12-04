# Hyperaudio — Product Roadmap & Version Plan

**Hyperaudio** is a 100% local, code-first multi-track audio editor, mixer, and mastering studio built for AI coding agents (`agy`, `claude`, `opencode`) and human producers—modeled on Hyperframes and Hypercanvas.

- **Source of truth:** Plain-text `mix.json` + `hyperaudio.json` + local `assets/`
- **Agent-native:** Mandatory MCP server + CLI + `SKILL.md` + PNG waveform snapshots
- **Human-native:** Localhost Web Studio UI with multi-track waveforms, Mute/Solo, playhead scrubbing, and live hot-reload

---

## v1.0 — Minimal Viable Studio (Foundation)
- CLI (`init`, `check`, `probe`, `slice`, `snapshot`, `render`, `preview`, `mcp`)
- FFmpeg DSP engine: trim, loop, speed, fades, gain, pan, parametric EQ, compressor, sidechain ducking, LUFS `loudnorm`, limiter
- Web Studio UI (`/__studio`) with WebSocket live reload, range-request streaming, and multi-track playback
- Stdio MCP server exposing `list_tracks`, `probe_audio`, `check_project`, `snapshot_waveform`, `slice_audio`, `render_output`

## v2.0 — Presets, Beat Sync & Voice Cleanup
- Built-in voice/podcast/hospital-reel presets (`hyperaudio preset add voice-clean`)
- Automated silence trimming (`silenceremove`), de-essing, and noise reduction (RNNoise / `afftdn`)
- Beat/onset markers exported to JSON for syncing cuts with Hyperframes video timelines

## v3.0 — Interactive Studio Editing & Keyframes
- Drag-to-move/trim clips and drag fade handles directly in `/__studio`, writing clean diffs back to `mix.json`
- Keyframed volume/pan automation curves
- Stem export (`--stems`) and batch processing across `projects/`
