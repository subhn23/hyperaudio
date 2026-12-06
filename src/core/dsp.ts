import type { ResolvedClip, ResolvedTrack } from "./project.js";
import { duckList, type EqConfig, type FxConfig, type Keyframe, type MixConfig, type TrackConfig } from "./schema.js";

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

function buildEqFilters(eq?: EqConfig): string[] {
  if (!eq) return [];
  const filters: string[] = [];
  if (eq.highpassHz) filters.push(`highpass=f=${eq.highpassHz}`);
  if (eq.lowpassHz) filters.push(`lowpass=f=${eq.lowpassHz}`);
  for (const band of eq.bands) {
    filters.push(`equalizer=f=${band.frequencyHz}:t=q:w=${band.q}:g=${band.gainDb}`);
  }
  return filters;
}

function compressorFilter(c: {
  thresholdDb: number;
  ratio: number;
  attackMs: number;
  releaseMs: number;
  makeupDb: number;
}): string {
  return `acompressor=threshold=${c.thresholdDb}dB:ratio=${c.ratio}:attack=${c.attackMs}:release=${c.releaseMs}:makeup=${c.makeupDb}dB`;
}

const num = (n: number) => Number(n.toFixed(6)).toString();

/** Build ffmpeg filters for an `fx[]` chain. */
export function buildFxFilters(fx: FxConfig[], sampleRate: number): string[] {
  const out: string[] = [];
  for (const f of fx) {
    switch (f.type) {
      case "reverb": {
        // Multi-tap echo cloud approximating a room tail
        const mults = [0.5, 1, 1.5, 2.2, 3.1, 4.3];
        const delays = mults.map((m) => Math.round(f.sizeMs * m));
        const decays = mults.map((_, i) => Math.min(0.95, f.mix * Math.pow(f.decay, i * 0.6 + 0.4)));
        out.push(`aecho=0.8:0.9:${delays.join("|")}:${decays.map((d) => d.toFixed(3)).join("|")}`);
        break;
      }
      case "delay": {
        const taps = 4;
        const delays = Array.from({ length: taps }, (_, i) => Math.round(f.delayMs * (i + 1)));
        const decays = Array.from({ length: taps }, (_, i) => Math.min(0.95, f.mix * Math.pow(f.feedback, i)));
        out.push(`aecho=0.9:0.9:${delays.join("|")}:${decays.map((d) => d.toFixed(3)).join("|")}`);
        break;
      }
      case "chorus":
        out.push(`chorus=in_gain=0.7:out_gain=0.9:delays=55:decays=0.4:speeds=${f.speedHz}:depths=${f.depth}`);
        break;
      case "flanger":
        out.push(`flanger=delay=${f.delayMs}:depth=${f.depth}:speed=${f.speedHz}`);
        break;
      case "phaser":
        out.push(`aphaser=speed=${f.speedHz}:decay=${f.decay}`);
        break;
      case "pitch": {
        if (Math.abs(f.semitones) < 1e-6) break;
        const ratio = Math.pow(2, f.semitones / 12);
        // Resample-shift the pitch, then undo the tempo change
        out.push(
          `asetrate=${Math.round(sampleRate * ratio)}`,
          `aresample=${sampleRate}`,
          ...buildAtempoChain(1 / ratio)
        );
        break;
      }
      case "noiseReduction":
        out.push(`afftdn=nr=${f.reductionDb}:nf=${f.noiseFloorDb}`);
        break;
      case "rnndn": {
        const m = f.model.replace(/([\\':,;\[\]])/g, "\\$1");
        out.push(`arnndn=m=${m}:mix=${num(f.mix)}`);
        break;
      }
      case "deesser":
        out.push(`deesser=i=${f.intensity}:m=0.5:f=${f.frequency}`);
        break;
      case "declick":
        out.push("adeclick");
        break;
      case "declip":
        out.push("adeclip");
        break;
      case "hum":
        for (let h = 1; h <= f.harmonics; h++) {
          out.push(`equalizer=f=${f.frequencyHz * h}:t=q:w=${f.q}:g=-40`);
        }
        break;
      case "gate": {
        const thr = dbToLinear(f.thresholdDb, 0.00001, 1);
        out.push(`agate=threshold=${thr.toFixed(6)}:ratio=${f.ratio}:attack=${f.attackMs}:release=${f.releaseMs}`);
        break;
      }
      case "limiter": {
        const lim = dbToLinear(f.limitDb, 0.0625, 1);
        out.push(`alimiter=limit=${lim.toFixed(4)}:level=disabled`);
        break;
      }
      case "leveler":
        out.push(`dynaudnorm=f=${f.frameMs}:g=${f.gaussSize}`);
        break;
    }
  }
  return out;
}

/** Piecewise-linear ffmpeg expression in `t` through sorted keyframes (holds end values). */
export function keyframeExpr(kfs: Keyframe[]): string {
  const pts = [...kfs].sort((a, b) => a.t - b.t).filter((k, i, arr) => i === 0 || k.t - arr[i - 1].t > 1e-6);
  if (pts.length === 1) return num(pts[0].value);
  let expr = num(pts[pts.length - 1].value);
  for (let i = pts.length - 2; i >= 0; i--) {
    const a = pts[i];
    const b = pts[i + 1];
    expr = `if(lt(t,${num(b.t)}),${num(a.value)}+(${num(b.value - a.value)})*(t-${num(a.t)})/${num(b.t - a.t)},${expr})`;
  }
  return `if(lt(t,${num(pts[0].t)}),${num(pts[0].value)},${expr})`;
}

/** `volume` filter driven by a dB keyframe curve. */
export function gainAutomationFilter(kfs: Keyframe[]): string {
  return `volume='pow(10,(${keyframeExpr(kfs)})/20)':eval=frame`;
}

/**
 * Constant-power pan law. Centre is unity gain; hard left/right sit at +3 dB on
 * the active channel (sqrt(2) * cos/sin), so perceived power stays constant
 * across the field. Mono mixes ignore pan.
 */
export function panGains(pan: number): { left: number; right: number } {
  const p = Math.max(-1, Math.min(1, pan));
  const theta = ((p + 1) * Math.PI) / 4; // 0..pi/2
  return { left: Math.SQRT2 * Math.cos(theta), right: Math.SQRT2 * Math.sin(theta) };
}

function buildPanFilter(pan: number, channels: number): string | null {
  if (channels !== 2 || Math.abs(pan) < 1e-4) return null;
  const { left, right } = panGains(pan);
  return `pan=stereo|c0=${left.toFixed(4)}*c0|c1=${right.toFixed(4)}*c1`;
}

export interface LoudnessMeasurement {
  input_i: string;
  input_tp: string;
  input_lra: string;
  input_thresh: string;
  target_offset: string;
}

/**
 * Master bus filter chain. When `measured` is supplied, loudnorm runs in linear
 * (second-pass) mode so the integrated loudness lands on target.
 */
export function buildMasterChain(mix: MixConfig, measured?: LoudnessMeasurement): string[] {
  const chain: string[] = [];
  const m = mix.master;
  if (Math.abs(m.gainDb) > 1e-4) chain.push(`volume=${m.gainDb}dB`);
  chain.push(...buildEqFilters(m.eq));
  if (m.compressor?.enabled) chain.push(compressorFilter(m.compressor));
  chain.push(...buildFxFilters(m.fx ?? [], mix.sampleRate));
  if (m.loudnorm?.enabled) {
    const ln = m.loudnorm;
    let f = `loudnorm=I=${ln.targetI}:TP=${ln.targetTP}:LRA=${ln.targetLRA}`;
    if (measured) {
      f += `:measured_I=${measured.input_i}:measured_TP=${measured.input_tp}:measured_LRA=${measured.input_lra}:measured_thresh=${measured.input_thresh}:offset=${measured.target_offset}:linear=true`;
    }
    chain.push(f);
  }
  if (m.limiter?.enabled) {
    const lim = dbToLinear(m.limiter.limitDb, 0.0625, 1);
    chain.push(`alimiter=limit=${lim.toFixed(4)}:level=disabled`);
  }
  return chain;
}

/**
 * Clip chain up to (not including) gain / pan / fades / placement: trim, resample, loop, reverse,
 * speed, DC removal, clip EQ, clip fx and peak-normalise gain. The Studio renders this server-side
 * so browser playback is pitch-correct and matches the offline render.
 */
export function buildClipSourceChain(clip: ResolvedClip, sampleRate: number, channelLayout: string): string[] {
  const cfg = clip.config;
  const segDur = buildAtEndSafeDuration(clip);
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
  if (cfg.reverse) chain.push("areverse");

  chain.push(...buildAtempoChain(clip.speed));
  if (cfg.removeDc) chain.push("highpass=f=10");
  chain.push(...buildEqFilters(cfg.eq));
  chain.push(...buildFxFilters(cfg.fx, sampleRate));
  if (Math.abs(clip.normalizeGainDb) > 1e-4) chain.push(`volume=${clip.normalizeGainDb}dB`);
  return chain;
}

/** Input seek/trim args for a clip (used by both the offline render and the Studio clip renderer). */
export function clipInputArgs(clip: ResolvedClip): string[] {
  const segDur = buildAtEndSafeDuration(clip);
  const args: string[] = [];
  if (clip.in > 0) args.push("-ss", clip.in.toFixed(4));
  args.push("-t", (clip.loop ? segDur : segDur + 0.05).toFixed(4));
  args.push("-i", clip.absPath);
  return args;
}

function buildClipChain(clip: ResolvedClip, sampleRate: number, channels: number, channelLayout: string): string[] {
  const cfg = clip.config;
  const chain = buildClipSourceChain(clip, sampleRate, channelLayout);

  if (Math.abs(clip.gainDb) > 1e-4) chain.push(`volume=${clip.gainDb}dB`);
  if (cfg.automation?.gainDb) chain.push(gainAutomationFilter(cfg.automation.gainDb));

  const pan = buildPanFilter(cfg.pan, channels);
  if (pan) chain.push(pan);

  if (clip.fadeIn > 0) {
    const fi = Math.min(clip.fadeIn, clip.duration);
    chain.push(`afade=t=in:st=0:d=${fi.toFixed(4)}:curve=${clip.fadeInCurve}`);
  }
  if (clip.fadeOut > 0) {
    const fo = Math.min(clip.fadeOut, clip.duration);
    const st = Math.max(0, clip.duration - fo);
    chain.push(`afade=t=out:st=${st.toFixed(4)}:d=${fo.toFixed(4)}:curve=${clip.fadeOutCurve}`);
  }

  const delayMs = Math.round(clip.start * 1000);
  if (delayMs > 0) chain.push(`adelay=${delayMs}:all=1`);
  return chain;
}

export function buildFfmpegPlan(
  mix: MixConfig,
  resolvedTracks: ResolvedTrack[],
  totalDuration: number,
  opts: { skipMaster?: boolean; stemOf?: string } = {}
): FfmpegPlan {
  const sampleRate = mix.sampleRate;
  const channels = mix.channels;
  const channelLayout = channels === 1 ? "mono" : "stereo";
  const resolvedMap = new Map(resolvedTracks.map((t) => [t.id, t]));
  const byId = new Map(mix.tracks.map((t) => [t.id, t]));
  const duration = Math.max(0.1, totalDuration);

  // --- Which tracks/buses are audible ---------------------------------------
  const parentOf = (t: TrackConfig): TrackConfig | undefined =>
    t.output && t.output !== t.id ? byId.get(t.output) : undefined;
  const childrenOf = new Map<string, TrackConfig[]>();
  for (const t of mix.tracks) {
    const p = parentOf(t);
    if (p) childrenOf.set(p.id, [...(childrenOf.get(p.id) ?? []), t]);
  }

  // Solo: soloed nodes, their ancestors (so they reach master) and descendants (a soloed bus plays its inputs).
  // Stem renders ignore solo entirely.
  const hasSolo = !opts.stemOf && mix.tracks.some((t) => !t.mute && t.solo);
  const soloAudible = new Set<string>();
  if (hasSolo) {
    const addDescendants = (id: string) => {
      for (const c of childrenOf.get(id) ?? []) {
        if (!soloAudible.has(c.id)) {
          soloAudible.add(c.id);
          addDescendants(c.id);
        }
      }
    };
    for (const t of mix.tracks) {
      if (t.mute || !t.solo) continue;
      addDescendants(t.id);
      let cur: TrackConfig | undefined = t;
      const guard = new Set<string>();
      while (cur && !guard.has(cur.id)) {
        guard.add(cur.id);
        soloAudible.add(cur.id);
        cur = parentOf(cur);
      }
    }
  }
  const audible = (t: TrackConfig) => !t.mute && (!hasSolo || soloAudible.has(t.id));

  const signalMemo = new Map<string, boolean>();
  const hasSignal = (t: TrackConfig, stack = new Set<string>()): boolean => {
    if (signalMemo.has(t.id)) return signalMemo.get(t.id)!;
    if (stack.has(t.id) || !audible(t)) return false;
    stack.add(t.id);
    const own = (resolvedMap.get(t.id)?.clips.length ?? 0) > 0;
    const sig = own || (childrenOf.get(t.id) ?? []).some((c) => hasSignal(c, stack));
    stack.delete(t.id);
    signalMemo.set(t.id, sig);
    return sig;
  };
  const reachesMaster = (t: TrackConfig, guard = new Set<string>()): boolean => {
    if (guard.has(t.id) || !audible(t)) return false;
    guard.add(t.id);
    const p = parentOf(t);
    return p ? reachesMaster(p, guard) : true;
  };
  let activeTracks = mix.tracks.filter((t) => hasSignal(t) && reachesMaster(t));
  if (opts.stemOf) {
    // Stem: only the target, its inputs and (transitively) its ducking sources are processed.
    const target = byId.get(opts.stemOf);
    if (!target) throw new Error(`Stem track "${opts.stemOf}" not found.`);
    const needed = new Set<string>();
    const need = (t: TrackConfig) => {
      if (needed.has(t.id) || !hasSignal(t)) return;
      needed.add(t.id);
      for (const c of childrenOf.get(t.id) ?? []) need(c);
      for (const d of duckList(t)) {
        const src = byId.get(d.byTrack);
        if (src && src.id !== t.id) need(src);
      }
    };
    need(target);
    activeTracks = mix.tracks.filter((t) => needed.has(t.id));
  }
  const activeMap = new Map(activeTracks.map((t) => [t.id, t]));

  const inputArgs: string[] = [];
  const filters: string[] = [];

  // Silent anchor input so mix length and empty mixes always work cleanly
  inputArgs.push("-f", "lavfi", "-t", duration.toFixed(4), "-i", `anullsrc=r=${sampleRate}:cl=${channelLayout}`);
  const anchorLabel = "[0:a]";

  if (activeTracks.length === 0) {
    filters.push(`${anchorLabel}anull[out_master]`);
    return { inputArgs, filterComplex: filters.join(";"), outputMap: "[out_master]", duration, sampleRate, channels };
  }

  // --- Clip chains per track --------------------------------------------------
  let nextInputIdx = 1;
  const clipLabelsByTrack = new Map<string, string[]>();
  for (const track of activeTracks) {
    const resolved = resolvedMap.get(track.id);
    const tSafe = sanitizeId(track.id);
    const labels: string[] = [];
    for (let ci = 0; ci < (resolved?.clips.length ?? 0); ci++) {
      const clip = resolved!.clips[ci];
      const inputIdx = nextInputIdx++;
      inputArgs.push(...clipInputArgs(clip));

      const label = `[c_${tSafe}_${ci}]`;
      filters.push(`[${inputIdx}:a]${buildClipChain(clip, sampleRate, channels, channelLayout).join(",")}${label}`);
      labels.push(label);
    }
    clipLabelsByTrack.set(track.id, labels);
  }

  // --- Duck consumers (sidechain taps per source) -------------------------------
  const duckConsumers = new Map<string, number>(); // source id -> number of sidechain taps
  for (const t of activeTracks) {
    for (const d of duckList(t)) {
      if (activeMap.has(d.byTrack) && d.byTrack !== t.id) {
        duckConsumers.set(d.byTrack, (duckConsumers.get(d.byTrack) ?? 0) + 1);
      }
    }
  }

  // --- Process tracks/buses in dependency order -----------------------------------
  const outLabel = new Map<string, string>(); // main output label per node
  const sidechainTaps = new Map<string, string[]>();
  const remaining = new Set(activeTracks.map((t) => t.id));

  const nodeDeps = (t: TrackConfig): string[] => {
    const deps: string[] = [];
    for (const c of childrenOf.get(t.id) ?? []) if (activeMap.has(c.id)) deps.push(c.id);
    for (const d of duckList(t)) if (activeMap.has(d.byTrack) && d.byTrack !== t.id) deps.push(d.byTrack);
    return deps;
  };

  while (remaining.size > 0) {
    let progressed = false;
    for (const id of Array.from(remaining)) {
      const track = activeMap.get(id)!;
      if (!nodeDeps(track).every((d) => outLabel.has(d))) continue;

      const tSafe = sanitizeId(id);
      // 1. sum own clips + routed children
      const inputs = [
        ...(clipLabelsByTrack.get(id) ?? []),
        ...(childrenOf.get(id) ?? []).filter((c) => activeMap.has(c.id)).map((c) => outLabel.get(c.id)!),
      ];
      const rawLabel = `[t_raw_${tSafe}]`;
      if (inputs.length === 1) {
        filters.push(`${inputs[0]}anull${rawLabel}`);
      } else {
        filters.push(`${inputs.join("")}amix=inputs=${inputs.length}:duration=longest:normalize=0${rawLabel}`);
      }

      // 2. track processing chain
      const chain: string[] = [];
      chain.push(...buildEqFilters(track.eq));
      if (track.compressor?.enabled) chain.push(compressorFilter(track.compressor));
      chain.push(...buildFxFilters(track.fx, sampleRate));
      if (Math.abs(track.gainDb) > 1e-4) chain.push(`volume=${track.gainDb}dB`);
      if (track.automation?.gainDb) chain.push(gainAutomationFilter(track.automation.gainDb));

      let cur = rawLabel;
      const flush = (suffix: string, extra: string[] = []) => {
        const all = [...chain, ...extra];
        chain.length = 0;
        if (all.length === 0) return;
        const next = `[t_${suffix}_${tSafe}]`;
        filters.push(`${cur}${all.join(",")}${next}`);
        cur = next;
      };

      if (track.automation?.pan && channels === 2) {
        // Per-channel gain curves from the constant-power law
        flush("pre_pan");
        const P = keyframeExpr(track.automation.pan);
        const theta = `((${P})+1)*PI/4`;
        const l = `[t_pl_${tSafe}]`;
        const r = `[t_pr_${tSafe}]`;
        const l2 = `[t_pl2_${tSafe}]`;
        const r2 = `[t_pr2_${tSafe}]`;
        const pannedLabel = `[t_panned_${tSafe}]`;
        filters.push(`${cur}channelsplit=channel_layout=stereo${l}${r}`);
        filters.push(`${l}volume='sqrt(2)*cos(${theta})':eval=frame${l2}`);
        filters.push(`${r}volume='sqrt(2)*sin(${theta})':eval=frame${r2}`);
        filters.push(`${l2}${r2}join=inputs=2:channel_layout=stereo${pannedLabel}`);
        cur = pannedLabel;
      } else {
        const pf = buildPanFilter(track.pan, channels);
        if (pf) chain.push(pf);
      }
      // Pad to full mix length so sidechains never terminate early
      flush("pre", [`apad=whole_dur=${duration.toFixed(4)}`, `atrim=0:${duration.toFixed(4)}`]);

      // 3. ducking stages (one per sidechain source)
      let k = 0;
      for (const d of duckList(track)) {
        if (!activeMap.has(d.byTrack) || d.byTrack === id) continue;
        const sc = sidechainTaps.get(d.byTrack)!.shift()!;
        const threshLin = dbToLinear(d.thresholdDb, 0.000976563, 1);
        const makeupLin = dbToLinear(d.makeupDb, 1, 16);
        const ducked = `[t_duck${k++}_${tSafe}]`;
        filters.push(
          `${cur}${sc}sidechaincompress=threshold=${threshLin.toFixed(6)}:ratio=${d.ratio}:attack=${d.attackMs}:release=${d.releaseMs}:makeup=${makeupLin.toFixed(4)}${ducked}`
        );
        cur = ducked;
      }

      // 4. split off sidechain taps for tracks that duck by this one
      const taps = duckConsumers.get(id) ?? 0;
      if (taps > 0) {
        const mixOut = `[t_mix_${tSafe}]`;
        const scLabels = Array.from({ length: taps }, (_, i) => `[t_sc_${tSafe}_${i}]`);
        filters.push(`${cur}asplit=${1 + taps}${mixOut}${scLabels.join("")}`);
        outLabel.set(id, mixOut);
        sidechainTaps.set(id, scLabels);
      } else {
        outLabel.set(id, cur);
      }

      remaining.delete(id);
      progressed = true;
    }
    if (!progressed) {
      throw new Error("Unable to resolve routing/ducking dependency graph (check for cycles).");
    }
  }

  // --- Sum everything that routes straight to master ---------------------------------
  const masterInputs: string[] = [
    anchorLabel,
    ...(opts.stemOf
      ? [outLabel.get(opts.stemOf)!]
      : activeTracks
          .filter((t) => {
            const p = parentOf(t);
            return !p || !activeMap.has(p.id);
          })
          .map((t) => outLabel.get(t.id)!)),
  ];
  if (opts.stemOf) {
    // Ducking sources feed sidechains only. Their (otherwise dangling) main outputs are muted into the
    // master sum: ffmpeg's anullsink here starves the sidechain graph and silences the stem.
    for (const t of activeTracks) {
      const p = parentOf(t);
      if (t.id !== opts.stemOf && (!p || !activeMap.has(p.id))) {
        const z = `[t_zero_${sanitizeId(t.id)}]`;
        filters.push(`${outLabel.get(t.id)!}volume=0${z}`);
        masterInputs.push(z);
      }
    }
  }
  filters.push(
    `${masterInputs.join("")}amix=inputs=${masterInputs.length}:duration=longest:normalize=0,atrim=0:${duration.toFixed(4)},asetpts=PTS-STARTPTS[bus_raw]`
  );

  // --- Master bus chain (optionally deferred for the renderer's measured two-pass) ------
  const masterChain = opts.skipMaster ? [] : buildMasterChain(mix);
  filters.push(masterChain.length === 0 ? `[bus_raw]anull[out_master]` : `[bus_raw]${masterChain.join(",")}[out_master]`);

  return { inputArgs, filterComplex: filters.join(";"), outputMap: "[out_master]", duration, sampleRate, channels };
}
