import type { ResolvedClip, ResolvedTrack } from "./project.js";
import type { MixConfig, TrackConfig } from "./schema.js";

export interface FfmpegPlan {
  inputArgs: string[];
  filterComplex: string;
  outputMap: string;
  duration: number;
  sampleRate: number;
  channels: number;
}

function dbToLinear(db: number, min = 0.001, max = 1): number {
  const lin = Math.pow(10, db / 20);
  return Math.min(max, Math.max(min, lin));
}

function sanitizeId(id: string): string {
  return id.replace(/[^a-zA-Z0-9_]/g, "_");
}

function buildAtEndSafeDuration(clip: ResolvedClip): number {
  if (clip.loop) {
    return Math.max(0.05, clip.sourceDuration - clip.in);
  }
  return Math.max(0.05, clip.duration * clip.speed);
}

function buildAtempoChain(speed: number): string[] {
  const filters: string[] = [];
  let rem = speed;
  while (rem > 2.0) {
    filters.push("atempo=2.0");
    rem /= 2.0;
  }
  while (rem < 0.5) {
    filters.push("atempo=0.5");
    rem /= 0.5;
  }
  if (Math.abs(rem - 1.0) > 1e-4) {
    filters.push(`atempo=${rem.toFixed(6)}`);
  }
  return filters;
}

function buildEqFilters(track: TrackConfig): string[] {
  if (!track.eq) return [];
  const filters: string[] = [];
  if (track.eq.highpassHz) {
    filters.push(`highpass=f=${track.eq.highpassHz}`);
  }
  if (track.eq.lowpassHz) {
    filters.push(`lowpass=f=${track.eq.lowpassHz}`);
  }
  for (const band of track.eq.bands) {
    filters.push(
      `equalizer=f=${band.frequencyHz}:t=q:w=${band.q}:g=${band.gainDb}`
    );
  }
  return filters;
}

function buildPanFilter(pan: number, channels: number): string | null {
  if (channels !== 2 || Math.abs(pan) < 1e-4) return null;
  // Constant-power-like stereo balance: pan in [-1, 1]
  const clamped = Math.max(-1, Math.min(1, pan));
  const left = clamped <= 0 ? 1 : 1 - clamped;
  const right = clamped >= 0 ? 1 : 1 + clamped;
  return `pan=stereo|c0=${left.toFixed(4)}*c0|c1=${right.toFixed(4)}*c1`;
}

export function buildFfmpegPlan(
  mix: MixConfig,
  resolvedTracks: ResolvedTrack[],
  totalDuration: number
): FfmpegPlan {
  const sampleRate = mix.sampleRate;
  const channels = mix.channels;
  const channelLayout = channels === 1 ? "mono" : "stereo";
  const resolvedMap = new Map(resolvedTracks.map((t) => [t.id, t]));

  const hasSolo = mix.tracks.some((t) => !t.mute && t.solo);
  const activeTracks = mix.tracks.filter((t) => {
    if (t.mute) return false;
    if (hasSolo && !t.solo) return false;
    const resolved = resolvedMap.get(t.id);
    return resolved !== undefined && resolved.clips.length > 0;
  });

  const inputArgs: string[] = [];
  const filters: string[] = [];
  const duration = Math.max(0.1, totalDuration);

  // Silent anchor input so mix length and empty mixes always work cleanly
  inputArgs.push(
    "-f",
    "lavfi",
    "-t",
    duration.toFixed(4),
    "-i",
    `anullsrc=r=${sampleRate}:cl=${channelLayout}`
  );
  const anchorLabel = "[0:a]";

  if (activeTracks.length === 0) {
    filters.push(`${anchorLabel}anull[out_master]`);
    return {
      inputArgs,
      filterComplex: filters.join(";"),
      outputMap: "[out_master]",
      duration,
      sampleRate,
      channels,
    };
  }

  let nextInputIdx = 1;
  const trackPreLabels = new Map<string, string>();

  // 1. Build each active track's clips + EQ + Compressor + Gain + Pan
  for (const track of activeTracks) {
    const resolved = resolvedMap.get(track.id)!;
    const tSafe = sanitizeId(track.id);
    const clipOutLabels: string[] = [];

    for (let ci = 0; ci < resolved.clips.length; ci++) {
      const clip = resolved.clips[ci];
      const inputIdx = nextInputIdx++;
      const segDur = buildAtEndSafeDuration(clip);

      if (clip.in > 0) {
        inputArgs.push("-ss", clip.in.toFixed(4));
      }
      if (!clip.loop) {
        inputArgs.push("-t", (segDur + 0.05).toFixed(4));
      } else {
        inputArgs.push("-t", segDur.toFixed(4));
      }
      inputArgs.push("-i", clip.absPath);

      const chain: string[] = [];
      chain.push(`atrim=0:${segDur.toFixed(4)}`, "asetpts=PTS-STARTPTS");
      chain.push(
        `aresample=${sampleRate}`,
        `aformat=sample_fmts=fltp:sample_rates=${sampleRate}:channel_layouts=${channelLayout}`
      );

      if (clip.loop) {
        const loopSamples = Math.max(1, Math.ceil(segDur * sampleRate));
        chain.push(`aloop=loop=-1:size=${loopSamples}`);
        chain.push(`atrim=0:${clip.duration.toFixed(4)}`, "asetpts=PTS-STARTPTS");
      }

      chain.push(...buildAtempoChain(clip.speed));

      if (Math.abs(clip.gainDb) > 1e-4) {
        chain.push(`volume=${clip.gainDb}dB`);
      }

      if (clip.fadeIn > 0) {
        const fi = Math.min(clip.fadeIn, clip.duration);
        chain.push(`afade=t=in:st=0:d=${fi.toFixed(4)}`);
      }
      if (clip.fadeOut > 0) {
        const fo = Math.min(clip.fadeOut, clip.duration);
        const st = Math.max(0, clip.duration - fo);
        chain.push(`afade=t=out:st=${st.toFixed(4)}:d=${fo.toFixed(4)}`);
      }

      const delayMs = Math.round(clip.start * 1000);
      if (delayMs > 0) {
        chain.push(`adelay=${delayMs}:all=1`);
      }

      const clipLabel = `[c_${tSafe}_${ci}]`;
      filters.push(`[${inputIdx}:a]${chain.join(",")}${clipLabel}`);
      clipOutLabels.push(clipLabel);
    }

    const trackRawLabel = `[t_raw_${tSafe}]`;
    if (clipOutLabels.length === 1) {
      filters.push(`${clipOutLabels[0]}anull${trackRawLabel}`);
    } else {
      filters.push(
        `${clipOutLabels.join("")}amix=inputs=${clipOutLabels.length}:duration=longest:normalize=0${trackRawLabel}`
      );
    }

    const trackChain: string[] = [];
    trackChain.push(...buildEqFilters(track));

    if (track.compressor?.enabled) {
      const c = track.compressor;
      trackChain.push(
        `acompressor=threshold=${c.thresholdDb}dB:ratio=${c.ratio}:attack=${c.attackMs}:release=${c.releaseMs}:makeup=${c.makeupDb}dB`
      );
    }

    if (Math.abs(track.gainDb) > 1e-4) {
      trackChain.push(`volume=${track.gainDb}dB`);
    }

    const panFilter = buildPanFilter(track.pan, channels);
    if (panFilter) {
      trackChain.push(panFilter);
    }

    // Pad track to full mix duration so sidechaincompress never terminates early
    trackChain.push(`apad=whole_dur=${duration.toFixed(4)}`, `atrim=0:${duration.toFixed(4)}`);

    const preLabel = `[t_pre_${tSafe}]`;
    filters.push(`${trackRawLabel}${trackChain.join(",")}${preLabel}`);
    trackPreLabels.set(track.id, preLabel);
  }

  // 2. Resolve ducking dependencies in topological order
  const activeMap = new Map(activeTracks.map((t) => [t.id, t]));
  const finalTrackLabels = new Map<string, string>();
  const remaining = new Set(activeTracks.map((t) => t.id));

  // First determine which tracks duck by another active track
  const duckConsumers = new Map<string, string[]>();
  for (const t of activeTracks) {
    if (t.duck && activeMap.has(t.duck.byTrack)) {
      const list = duckConsumers.get(t.duck.byTrack) ?? [];
      list.push(t.id);
      duckConsumers.set(t.duck.byTrack, list);
    }
  }

  const trackAfterDuck = new Map<string, string>();
  const sidechainMap = new Map<string, string[]>();
  while (remaining.size > 0) {
    let progressed = false;
    for (const id of Array.from(remaining)) {
      const track = activeMap.get(id)!;
      const depId = track.duck && activeMap.has(track.duck.byTrack) ? track.duck.byTrack : null;
      if (depId && !trackAfterDuck.has(depId)) {
        continue;
      }

      const preLabel = trackPreLabels.get(id)!;
      if (depId && track.duck) {
        const d = track.duck;
        const scList = sidechainMap.get(depId)!;
        const scLabel = scList.shift()!;
        const threshLin = dbToLinear(d.thresholdDb, 0.000976563, 1);
        const makeupLin = dbToLinear(d.makeupDb, 1, 16);
        const duckedLabel = `[t_duck_${sanitizeId(id)}]`;
        filters.push(
          `${preLabel}${scLabel}sidechaincompress=threshold=${threshLin.toFixed(6)}:ratio=${d.ratio}:attack=${d.attackMs}:release=${d.releaseMs}:makeup=${makeupLin.toFixed(4)}${duckedLabel}`
        );
        trackAfterDuck.set(id, duckedLabel);
      } else {
        trackAfterDuck.set(id, preLabel);
      }

      // If other tracks duck by this track, split its output now
      const consumers = duckConsumers.get(id);
      const curLabel = trackAfterDuck.get(id)!;
      if (consumers && consumers.length > 0) {
        const tSafe = sanitizeId(id);
        const mixOut = `[t_mix_${tSafe}]`;
        const scLabels = consumers.map((_, idx) => `[t_sc_${tSafe}_${idx}]`);
        filters.push(
          `${curLabel}asplit=${1 + consumers.length}${mixOut}${scLabels.join("")}`
        );
        finalTrackLabels.set(id, mixOut);
        sidechainMap.set(id, scLabels);
      } else {
        finalTrackLabels.set(id, curLabel);
      }

      remaining.delete(id);
      progressed = true;
    }

    if (!progressed) {
      throw new Error("Unable to resolve ducking dependency graph (check for cycles).");
    }
  }

  const mixInputs = [anchorLabel, ...activeTracks.map((t) => finalTrackLabels.get(t.id)!)];
  filters.push(
    `${mixInputs.join("")}amix=inputs=${mixInputs.length}:duration=longest:normalize=0,atrim=0:${duration.toFixed(4)},asetpts=PTS-STARTPTS[bus_raw]`
  );

  // 3. Master bus chain
  const masterChain: string[] = [];
  if (Math.abs(mix.master.gainDb) > 1e-4) {
    masterChain.push(`volume=${mix.master.gainDb}dB`);
  }
  if (mix.master.loudnorm?.enabled) {
    const ln = mix.master.loudnorm;
    masterChain.push(
      `loudnorm=I=${ln.targetI}:TP=${ln.targetTP}:LRA=${ln.targetLRA}`
    );
  }
  if (mix.master.limiter?.enabled) {
    const lim = dbToLinear(mix.master.limiter.limitDb, 0.0625, 1);
    masterChain.push(`alimiter=limit=${lim.toFixed(4)}:level=disabled`);
  }

  if (masterChain.length === 0) {
    filters.push(`[bus_raw]anull[out_master]`);
  } else {
    filters.push(`[bus_raw]${masterChain.join(",")}[out_master]`);
  }

  return {
    inputArgs,
    filterComplex: filters.join(";"),
    outputMap: "[out_master]",
    duration,
    sampleRate,
    channels,
  };
}
