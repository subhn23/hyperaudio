function escapeHtml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

const STUDIO_CSS = String.raw`
* { box-sizing: border-box; margin: 0; padding: 0; }
body { font-family: system-ui, -apple-system, sans-serif; background: #0b1120; color: #e2e8f0; height: 100vh; display: flex; flex-direction: column; overflow: hidden; user-select: none; }
header { min-height: 52px; background: #111827; border-bottom: 1px solid #1e293b; display: flex; align-items: center; justify-content: space-between; padding: 6px 16px; gap: 12px; font-size: 13px; flex-wrap: wrap; }
.brand { display: flex; align-items: center; gap: 10px; font-weight: 600; min-width: 0; }
.ws-dot { width: 8px; height: 8px; border-radius: 50%; background: #64748b; }
.ws-dot.connected { background: #22c55e; }
.badge { background: #0a7690; color: #fff; font-size: 11px; padding: 2px 8px; border-radius: 999px; }
.transport, .controls, .edit-tools { display: flex; align-items: center; gap: 6px; }
.timecode { font-family: ui-monospace, SFMono-Regular, monospace; background: #0f172a; border: 1px solid #334155; padding: 4px 10px; border-radius: 6px; font-size: 13px; min-width: 100px; text-align: center; }
button svg { width: 14px; height: 14px; flex-shrink: 0; fill: none; stroke: currentColor; stroke-width: 2; stroke-linecap: round; stroke-linejoin: round; }
button { display: inline-flex; align-items: center; justify-content: center; gap: 5px; white-space: nowrap; background: #1e293b; color: #e2e8f0; border: 1px solid #334155; padding: 6px 11px; border-radius: 6px; cursor: pointer; font-size: 12px; }
button:hover:not(:disabled) { background: #283548; }
button:disabled { opacity: 0.4; cursor: default; }
button.primary { background: #0a7690; border-color: #0e8aa8; color: #fff; }
button.primary:hover { background: #0d89a7; }
button.active { background: #38bdf8; color: #0f172a; border-color: #38bdf8; font-weight: 600; }
#masterMeter { width: 120px; height: 22px; background: #0f172a; border: 1px solid #334155; border-radius: 4px; }
#issuesBar { display: none; background: #3f1d24; color: #fecdd3; padding: 6px 16px; font-size: 12px; border-bottom: 1px solid #7f1d1d; }
#noticeBar { display: none; background: #1e2a3a; color: #bcd; padding: 5px 16px; font-size: 11px; border-bottom: 1px solid #1e293b; }
.workspace { flex: 1; display: flex; overflow: hidden; }
.headers { width: 270px; flex-shrink: 0; background: #0f172a; border-right: 1px solid #1e293b; display: flex; flex-direction: column; overflow: hidden; }
.ruler-corner { height: 34px; flex-shrink: 0; border-bottom: 1px solid #1e293b; display: flex; align-items: center; padding: 0 12px; font-size: 11px; color: #94a3b8; text-transform: uppercase; letter-spacing: 0.06em; }
#trackHeaders { overflow: hidden; }
.track-header { height: 110px; border-bottom: 1px solid #1e293b; padding: 8px 10px; display: flex; flex-direction: column; justify-content: space-between; position: relative; }
.track-title { display: flex; align-items: center; justify-content: space-between; gap: 6px; font-weight: 600; font-size: 13px; }
.role-pill { font-size: 10px; text-transform: uppercase; padding: 2px 6px; border-radius: 4px; background: #1e293b; color: #94a3b8; }
.track-meta { font-size: 10px; color: #94a3b8; min-height: 12px; }
.track-btns { display: flex; gap: 6px; align-items: center; }
.track-btns button { padding: 2px 8px; font-size: 11px; }
.track-btns button.muted { background: #991b1b; border-color: #dc2626; color: #fff; }
.track-btns button.soloed { background: #d97706; border-color: #f59e0b; color: #fff; }
.slider-row { display: flex; align-items: center; gap: 6px; font-size: 10px; color: #94a3b8; }
.slider-row label { width: 28px; cursor: pointer; }
.slider-row input[type=range] { flex: 1; height: 14px; accent-color: #38bdf8; }
.slider-row span { width: 44px; text-align: right; font-family: ui-monospace, monospace; }
.track-meter { position: absolute; right: 4px; top: 8px; bottom: 8px; width: 5px; background: #0b1120; border-radius: 3px; }
.timeline-scroll { flex: 1; overflow: auto; position: relative; background: #090e1a; }
.timeline-inner { position: relative; min-height: 100%; }
#ruler { height: 34px; background: #111827; border-bottom: 1px solid #1e293b; position: sticky; top: 0; z-index: 9; cursor: pointer; }
.tick { position: absolute; top: 0; bottom: 0; border-left: 1px solid #334155; font-size: 10px; color: #94a3b8; padding: 4px 0 0 4px; pointer-events: none; }
.marker { position: absolute; top: 0; bottom: 0; border-left: 2px solid #facc15; z-index: 3; cursor: grab; }
.marker .mk-label { position: absolute; top: 14px; left: 3px; font-size: 10px; color: #facc15; white-space: nowrap; background: rgba(17,24,39,0.85); padding: 0 3px; border-radius: 2px; }
.marker.selected { border-left-color: #fff; }
.marker.selected .mk-label { color: #fff; }
.marker .mk-end { position: absolute; top: 0; bottom: 0; width: 7px; margin-left: -4px; cursor: ew-resize; border-right: 2px solid #facc15; }
.region-shade { position: absolute; top: 34px; bottom: 0; background: rgba(250, 204, 21, 0.07); pointer-events: none; z-index: 1; }
.lane { height: 110px; border-bottom: 1px solid #1e293b; position: relative; }
.lane.drop { background: rgba(56, 189, 248, 0.06); }
.lane .bus-note { position: absolute; left: 12px; top: 44px; font-size: 11px; color: #475569; pointer-events: none; }
.clip { position: absolute; top: 10px; height: 90px; border-radius: 6px; border: 1px solid; overflow: hidden; cursor: grab; touch-action: none; }
.clip.selected { box-shadow: 0 0 0 2px #fff; z-index: 4; }
.clip.dragging { opacity: 0.85; cursor: grabbing; z-index: 6; }
.clip-label { position: absolute; top: 4px; left: 8px; font-size: 11px; font-weight: 600; color: #f8fafc; text-shadow: 0 1px 2px rgba(0,0,0,0.8); pointer-events: none; z-index: 2; white-space: nowrap; }
.clip canvas { width: 100%; height: 100%; display: block; pointer-events: none; }
.h-l, .h-r { position: absolute; top: 0; bottom: 0; width: 7px; cursor: ew-resize; z-index: 3; }
.h-l { left: 0; } .h-r { right: 0; }
.h-l:hover, .h-r:hover { background: rgba(255,255,255,0.25); }
.fade-h { position: absolute; top: 0; width: 11px; height: 11px; background: #fff; opacity: 0.55; border-radius: 50%; cursor: ew-resize; z-index: 4; transform: translate(-50%, 2px); }
.fade-h:hover { opacity: 1; }
.track-btns button.auto-on { background: #be185d; border-color: #f472b6; color: #fff; }
.auto-layer { position: absolute; left: 0; top: 0; z-index: 5; cursor: crosshair; touch-action: none; }
.auto-layer circle { cursor: grab; }
.lane.auto-mode .clip { pointer-events: none; opacity: 0.5; }
#playhead { position: absolute; top: 0; bottom: 0; width: 2px; background: #f43f5e; pointer-events: none; z-index: 10; left: 0; }
#specPanel { display: none; border-top: 1px solid #1e293b; position: relative; background: #000; }
#specPanel img { display: block; height: 160px; }
#specPanel .spec-label { position: absolute; top: 4px; left: 8px; font-size: 10px; color: #94a3b8; background: rgba(0,0,0,0.6); padding: 1px 5px; border-radius: 3px; }
footer { height: 36px; background: #111827; border-top: 1px solid #1e293b; padding: 0 16px; display: flex; align-items: center; justify-content: space-between; font-size: 12px; color: #94a3b8; gap: 12px; }
footer .err { color: #fca5a5; }
`;

const STUDIO_JS = String.raw`
(function () {
  'use strict';
  var $ = function (id) { return document.getElementById(id); };
  var ROLE_COLOR = { voice: '#38bdf8', music: '#2dd4bf', sfx: '#f59e0b', ambience: '#a78bfa', bus: '#94a3b8' };
  var LANE_H = 110, SNAP_PX = 8;
  var CURVES = {
    tri: function (x) { return x; },
    qsin: function (x) { return Math.sin(x * Math.PI / 2); },
    hsin: function (x) { return (1 - Math.cos(x * Math.PI)) / 2; },
    esin: function (x) { return (1 - Math.cos(x * Math.PI)) / 2; },
    log: function (x) { return Math.log10(0.1 + 0.9 * x) + 1; },
    ipar: function (x) { return 1 - (1 - x) * (1 - x); },
    par: function (x) { return x * x; },
    qua: function (x) { return x * x; },
    cub: function (x) { return x * x * x; },
    squ: Math.sqrt,
    cbr: Math.cbrt,
    exp: function (x) { return x * x; },
    iqsin: function (x) { return 1 - Math.cos(x * Math.PI / 2); },
    ihsin: function (x) { return (1 - Math.cos(x * Math.PI)) / 2; },
    dese: function (x) { return (1 - Math.cos(x * Math.PI)) / 2; },
    desi: function (x) { return (1 - Math.cos(x * Math.PI)) / 2; }
  };

  var el = {
    wsDot: $('wsDot'), issuesBar: $('issuesBar'), noticeBar: $('noticeBar'), trackHeaders: $('trackHeaders'),
    lanes: $('lanes'), ruler: $('ruler'), inner: $('timelineInner'), scroll: $('scrollArea'), playhead: $('playhead'),
    timecode: $('timecode'), playBtn: $('playBtn'), masterBtn: $('masterBtn'), status: $('statusText'),
    masterMeta: $('masterMeta'), masterMeter: $('masterMeter'), specPanel: $('specPanel'), specImg: $('specImg'),
    undoBtn: $('undoBtn'), redoBtn: $('redoBtn'), snapBtn: $('snapBtn'), specBtn: $('specBtn'), regionShades: $('regionShades')
  };

  var S = { raw: null, mix: null, check: null };
  var pxPerSec = 40, totalDuration = 30;
  var selClip = null, selMarker = null;
  var undoStack = [], redoStack = [];
  var snapOn = true, showSpec = false, dragging = false;
  var autoView = {};
  var AUTO = { gainDb: { min: -24, max: 12, color: '#f472b6', label: 'G' }, pan: { min: -1, max: 1, color: '#facc15', label: 'P' } };
  var playOffset = 0, playing = false, mode = 'live';
  var ctx = null, g = null, baseTime = 0, offsetAtStart = 0, rafId = null, duckTimer = null, srcNodes = [];
  var bufferCache = new Map();
  var masterAudio = null, lastMasterInfo = '';
  var reloadTimer = null;

  var ICONS = {
    start: '<path d="M6 5v14M19 5l-10 7 10 7z"/>',
    play: '<path d="M7 4l13 8-13 8z"/>',
    pause: '<path d="M8 5v14M16 5v14"/>',
    stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>',
    undo: '<path d="M9 7L4 12l5 5M4 12h11a5 5 0 0 1 0 10h-2"/>',
    redo: '<path d="M15 7l5 5-5 5M20 12H9a5 5 0 0 0 0 10h2"/>',
    split: '<circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M8.5 8L20 18M8.5 16L20 6"/>',
    duplicate: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15V5a1 1 0 0 1 1-1h9"/>',
    trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 13h10l1-13"/>',
    marker: '<path d="M6 21V4M6 4h12l-3 4 3 4H6"/>',
    region: '<path d="M5 4v16M19 4v16M9 12h6"/>',
    snap: '<path d="M6 4v8a6 6 0 0 0 12 0V4h-4v8a2 2 0 0 1-4 0V4z"/>',
    zoomOut: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6"/>',
    zoomIn: '<circle cx="11" cy="11" r="7"/><path d="M21 21l-5-5M8 11h6M11 8v6"/>',
    fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
    spec: '<path d="M4 10v4M8 6v12M12 3v18M16 7v10M20 10v4"/>',
    live: '<circle cx="12" cy="12" r="3"/><path d="M6 6a9 9 0 0 0 0 12M18 6a9 9 0 0 1 0 12"/>',
    render: '<path d="M13 3L5 14h6l-1 7 8-11h-6z"/>',
    reload: '<path d="M20 11a8 8 0 1 0-2 6M20 5v6h-6"/>',
    mute: '<path d="M4 9h4l5-4v14l-5-4H4zM17 9l5 6M22 9l-5 6"/>',
    solo: '<path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="4" y="14" width="4" height="6" rx="1"/><rect x="16" y="14" width="4" height="6" rx="1"/>',
    auto: '<path d="M3 17l6-8 5 5 7-9"/>'
  };
  function setBtn(btn, icon, label) {
    btn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true">' + ICONS[icon] + '</svg>';
    if (label) { var sp = document.createElement('span'); sp.textContent = label; btn.appendChild(sp); }
  }
  document.querySelectorAll('button[data-icon]').forEach(function (b) { setBtn(b, b.dataset.icon, b.textContent.trim()); });

  /* ---------- helpers ---------- */
  function fmtTime(sec) {
    var s = Math.max(0, sec), h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60;
    return (h ? h + ':' : '') + String(m).padStart(2, '0') + ':' + (s % 60).toFixed(2).padStart(5, '0');
  }
  function fmtTick(sec, step) {
    if (step < 1) return sec.toFixed(1) + 's';
    var h = Math.floor(sec / 3600), m = Math.floor(sec / 60) % 60, s = Math.round(sec % 60);
    if (sec < 60) return s + 's';
    return (h ? h + ':' + String(m).padStart(2, '0') : m) + ':' + String(s).padStart(2, '0');
  }
  function round3(n) { return Math.round(n * 1000) / 1000; }
  function dbToLin(db) { return Math.pow(10, db / 20); }
  function linToDb(l) { return l > 1e-6 ? 20 * Math.log10(l) : -120; }
  function status(msg, isErr) {
    el.status.textContent = msg;
    el.status.className = isErr ? 'err' : '';
  }
  function kfValue(kfs, t) {
    if (!kfs || !kfs.length) return 0;
    var pts = kfs.slice().sort(function (a, b) { return a.t - b.t; });
    if (t <= pts[0].t) return pts[0].value;
    for (var i = 1; i < pts.length; i++) {
      if (t < pts[i].t) {
        var a = pts[i - 1], b = pts[i];
        return a.value + (b.value - a.value) * (t - a.t) / (b.t - a.t);
      }
    }
    return pts[pts.length - 1].value;
  }
  function panGains(p) {
    p = Math.max(-1, Math.min(1, p));
    var th = (p + 1) * Math.PI / 4;
    return [Math.SQRT2 * Math.cos(th), Math.SQRT2 * Math.sin(th)];
  }
  function trackCfg(id) { return (S.mix && S.mix.tracks.filter(function (t) { return t.id === id; })[0]) || null; }
  function allClips() {
    var out = [];
    if (!S.check) return out;
    S.check.tracks.forEach(function (t) { t.clips.forEach(function (c) { out.push({ clip: c, track: t }); }); });
    return out;
  }
  function findClip(id) { return allClips().filter(function (x) { return x.clip.id === id; })[0] || null; }
  function duckList(t) { return !t || !t.duck ? [] : (Array.isArray(t.duck) ? t.duck : [t.duck]); }

  /* ---------- API ---------- */
  async function post(path, body) {
    var r = await fetch(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    var j = await r.json().catch(function () { return {}; });
    if (!r.ok) throw new Error(j.error || ('HTTP ' + r.status));
    return j;
  }
  function pushUndo() {
    if (!S.raw) return;
    undoStack.push(JSON.stringify(S.raw));
    if (undoStack.length > 100) undoStack.shift();
    redoStack = [];
    updateUndoButtons();
  }
  function updateUndoButtons() {
    el.undoBtn.disabled = undoStack.length === 0;
    el.redoBtn.disabled = redoStack.length === 0;
  }
  async function edit(op, args) {
    pushUndo();
    try {
      var r = await post('/__api/edit', { op: op, args: args });
      await loadMix();
      return r.result;
    } catch (e) {
      undoStack.pop();
      updateUndoButtons();
      status('Edit failed: ' + e.message, true);
      await loadMix();
      return null;
    }
  }
  async function undo() {
    if (!undoStack.length || !S.raw) return;
    redoStack.push(JSON.stringify(S.raw));
    var prev = JSON.parse(undoStack.pop());
    try { await post('/__api/mix', { raw: prev }); status('Undo'); } catch (e) { status('Undo failed: ' + e.message, true); }
    await loadMix();
  }
  async function redo() {
    if (!redoStack.length || !S.raw) return;
    undoStack.push(JSON.stringify(S.raw));
    var next = JSON.parse(redoStack.pop());
    try { await post('/__api/mix', { raw: next }); status('Redo'); } catch (e) { status('Redo failed: ' + e.message, true); }
    await loadMix();
  }

  /* ---------- load / render ---------- */
  async function loadMix() {
    var res = await fetch('/__api/mix');
    var data = await res.json();
    S = data;
    var maxEnd = 0;
    allClips().forEach(function (x) { maxEnd = Math.max(maxEnd, x.clip.start + x.clip.duration); });
    totalDuration = Math.max(1, data.check.duration || maxEnd || 10);

    var errs = (data.check.issues || []).filter(function (i) { return i.level === 'error'; });
    el.issuesBar.style.display = errs.length ? 'block' : 'none';
    el.issuesBar.textContent = errs.map(function (e) { return e.message; }).join(' | ');

    var notes = [];
    if (S.mix) {
      var anyTrackFx = S.mix.tracks.some(function (t) { return t.fx && t.fx.length; });
      var masterFx = S.mix.master.fx && S.mix.master.fx.length;
      var ln = S.mix.master.loudnorm;
      if (anyTrackFx) notes.push('track FX');
      if (masterFx) notes.push('master FX');
      if (ln && ln.enabled) notes.push('loudnorm (' + ln.targetI + ' LUFS)');
      var lnTxt = ln && ln.enabled ? ('Loudnorm ' + ln.targetI + ' LUFS') : 'Loudnorm off';
      el.masterMeta.textContent = 'SR ' + S.mix.sampleRate + ' Hz · ' + lnTxt + (lastMasterInfo ? ' · ' + lastMasterInfo : '');
    }
    el.noticeBar.style.display = notes.length ? 'block' : 'none';
    el.noticeBar.textContent = 'Live preview skips: ' + notes.join(', ') + '. Ducking and dynamics are approximate. Use "Render Master Preview" for the exact mastered result.';

    if (selClip && !findClip(selClip)) selClip = null;
    if (selMarker && !(S.mix && S.mix.markers.some(function (m) { return m.id === selMarker; }))) selMarker = null;
    status(data.check.tracks.length + ' tracks · ' + totalDuration.toFixed(2) + 's');
    updateUndoButtons();
    renderTimeline();
    if (playing && mode === 'live') { stopSources(); startLive(); }
  }

  function fitPps() { return Math.max(300, el.scroll.clientWidth - 60) / Math.max(1, totalDuration); }
  /* The lower limit is whatever fits the whole mix on screen, however long it is. */
  function setPps(next, anchorX) {
    var ax = anchorX === undefined ? el.scroll.clientWidth / 2 : anchorX;
    var anchor = (el.scroll.scrollLeft + ax) / pxPerSec;
    pxPerSec = Math.min(400, Math.max(Math.min(3, fitPps()), next));
    renderTimeline();
    el.scroll.scrollLeft = anchor * pxPerSec - ax;
    refreshView();
  }
  function fitTimeline() { setPps(fitPps()); el.scroll.scrollLeft = 0; refreshView(); }

  /* Only the visible part of the ruler and waveforms is drawn. */
  function renderTicks() {
    el.ruler.querySelectorAll('.tick').forEach(function (n) { n.remove(); });
    var steps = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
    var step = steps.filter(function (s) { return s * pxPerSec >= 60; })[0] || steps[steps.length - 1];
    var from = Math.floor(Math.max(0, el.scroll.scrollLeft - 200) / pxPerSec / step) * step;
    var to = Math.min(totalDuration, (el.scroll.scrollLeft + el.scroll.clientWidth + 200) / pxPerSec);
    for (var s = from; s <= to; s += step) {
      var tick = document.createElement('div');
      tick.className = 'tick';
      tick.style.left = (s * pxPerSec) + 'px';
      tick.textContent = fmtTick(s, step);
      el.ruler.appendChild(tick);
    }
  }
  var viewRaf = null;
  function refreshView() {
    cancelAnimationFrame(viewRaf);
    viewRaf = requestAnimationFrame(function () {
      renderTicks();
      el.lanes.querySelectorAll('.clip').forEach(function (n) { if (n.redraw) n.redraw(); });
    });
  }

  function updatePlayheadUI() {
    var pos = Math.min(totalDuration, Math.max(0, playOffset));
    el.playhead.style.left = (pos * pxPerSec) + 'px';
    el.timecode.textContent = fmtTime(pos);
  }

  function snapPoints(excludeClipId) {
    var pts = [0, playOffset];
    allClips().forEach(function (x) {
      if (x.clip.id === excludeClipId) return;
      pts.push(x.clip.start, x.clip.start + x.clip.duration);
    });
    if (S.mix) S.mix.markers.forEach(function (m) { pts.push(m.t); if (m.end !== undefined) pts.push(m.end); });
    return pts;
  }
  function snapTime(t, pts, free) {
    if (free || !snapOn) return round3(t);
    var best = t, bd = SNAP_PX / pxPerSec;
    pts.forEach(function (p) { var d = Math.abs(p - t); if (d < bd) { bd = d; best = p; } });
    return round3(best);
  }

  function renderTimeline() {
    if (!S.check) return;
    var width = Math.max(el.scroll.clientWidth, Math.ceil(totalDuration * pxPerSec) + 40);
    el.inner.style.width = width + 'px';

    el.ruler.innerHTML = '';
    renderTicks();
    renderMarkers();

    el.trackHeaders.innerHTML = '';
    el.lanes.innerHTML = '';
    S.check.tracks.forEach(function (rt, ti) {
      var cfg = trackCfg(rt.id) || rt;
      el.trackHeaders.appendChild(buildHeader(rt, cfg));
      el.lanes.appendChild(buildLane(rt, cfg, ti));
    });
    updateSpec();
    updatePlayheadUI();
    refreshView();
  }

  function buildHeader(rt, cfg) {
    var hdr = document.createElement('div');
    hdr.className = 'track-header';
    hdr.dataset.track = rt.id;
    var gainDb = cfg.gainDb || 0, pan = cfg.pan || 0;
    var routed = cfg.output ? ' → ' + cfg.output : '';
    var chips = [];
    if (cfg.eq) chips.push('EQ');
    if (cfg.compressor && cfg.compressor.enabled) chips.push('COMP');
    if (duckList(cfg).length) chips.push('DUCK');
    if (cfg.fx && cfg.fx.length) chips.push('FX×' + cfg.fx.length);
    if (cfg.automation) chips.push('AUTO');
    hdr.innerHTML =
      '<div><div class="track-title"><span></span><span class="role-pill"></span></div><div class="track-meta"></div></div>' +
      '<div class="slider-row"><label title="Reset gain">Gain</label><input type="range" min="-60" max="12" step="0.5"><span></span></div>' +
      '<div class="slider-row"><label title="Reset pan">Pan</label><input type="range" min="-1" max="1" step="0.05"><span></span></div>' +
      '<div class="track-btns"><button data-act="mute" title="Mute"></button><button data-act="solo" title="Solo"></button><button data-act="auto" title="Automation lane: off, gain, pan. Click the lane to add a point, drag to move, double-click a point to delete"></button></div>' +
      '<canvas class="track-meter" width="5" height="94"></canvas>';
    hdr.querySelector('.track-title span').textContent = cfg.name || rt.id;
    hdr.querySelector('.role-pill').textContent = cfg.role;
    hdr.querySelector('.track-meta').textContent = (chips.join(' · ') + routed).trim();
    var sliders = hdr.querySelectorAll('input[type=range]'), vals = hdr.querySelectorAll('.slider-row span');
    var labels = hdr.querySelectorAll('.slider-row label');
    var gainIn = sliders[0], panIn = sliders[1];
    gainIn.value = gainDb; panIn.value = pan;
    var showG = function () { vals[0].textContent = (+gainIn.value).toFixed(1) + ' dB'; };
    var showP = function () { var p = +panIn.value; vals[1].textContent = p === 0 ? 'C' : (p < 0 ? 'L' + Math.round(-p * 100) : 'R' + Math.round(p * 100)); };
    showG(); showP();
    gainIn.addEventListener('input', function () { showG(); liveTrackGain(rt.id, +gainIn.value); });
    gainIn.addEventListener('change', function () { edit('setTrack', { trackId: rt.id, patch: { gainDb: +gainIn.value } }); });
    panIn.addEventListener('input', function () { showP(); liveTrackPan(rt.id, +panIn.value); });
    panIn.addEventListener('change', function () { edit('setTrack', { trackId: rt.id, patch: { pan: +panIn.value } }); });
    labels[0].addEventListener('click', function () { edit('setTrack', { trackId: rt.id, patch: { gainDb: 0 } }); });
    labels[1].addEventListener('click', function () { edit('setTrack', { trackId: rt.id, patch: { pan: 0 } }); });
    var mute = hdr.querySelector('[data-act=mute]'), solo = hdr.querySelector('[data-act=solo]');
    setBtn(mute, 'mute', 'M'); setBtn(solo, 'solo', 'S');
    if (cfg.mute) mute.classList.add('muted');
    if (cfg.solo) solo.classList.add('soloed');
    var autoBtn = hdr.querySelector('[data-act=auto]');
    setBtn(autoBtn, 'auto', autoView[rt.id] ? 'A' + AUTO[autoView[rt.id]].label : 'A');
    if (autoView[rt.id]) autoBtn.classList.add('auto-on');
    autoBtn.addEventListener('click', function () { cycleAutoView(rt.id); });
    mute.addEventListener('click', function () { edit('setTrack', { trackId: rt.id, patch: { mute: !cfg.mute } }); });
    solo.addEventListener('click', function () { edit('setTrack', { trackId: rt.id, patch: { solo: !cfg.solo } }); });
    return hdr;
  }

  function buildLane(rt, cfg, ti) {
    var lane = document.createElement('div');
    lane.className = 'lane';
    lane.dataset.track = rt.id;
    if (cfg.role === 'bus' && rt.clips.length === 0) {
      var note = document.createElement('div');
      note.className = 'bus-note';
      note.textContent = 'Bus — tracks routed here are summed, processed, then sent on';
      lane.appendChild(note);
    }
    lane.addEventListener('pointerdown', function (e) {
      if (e.target !== lane) return;
      selClip = null; selMarker = null;
      var rect = lane.getBoundingClientRect();
      seekTo((e.clientX - rect.left) / pxPerSec);
      renderTimeline();
    });
    rt.clips.forEach(function (clip) { lane.appendChild(buildClip(clip, rt, cfg)); });
    if (autoView[rt.id]) { lane.classList.add('auto-mode'); lane.appendChild(buildAutoLayer(rt, cfg, autoView[rt.id])); }
    return lane;
  }

  /* ---------- automation lanes ---------- */
  function setAutoView(trackId, param) {
    if (param) autoView[trackId] = param; else delete autoView[trackId];
    renderTimeline();
  }
  function cycleAutoView(trackId) {
    var cur = autoView[trackId];
    setAutoView(trackId, !cur ? 'gainDb' : cur === 'gainDb' ? 'pan' : null);
  }
  function buildAutoLayer(rt, cfg, param) {
    var NS = 'http://www.w3.org/2000/svg', def = AUTO[param], PAD = 10;
    var svg = document.createElementNS(NS, 'svg');
    var W = Math.max(el.scroll.clientWidth, Math.ceil(totalDuration * pxPerSec) + 40);
    svg.setAttribute('class', 'auto-layer');
    svg.setAttribute('width', W); svg.setAttribute('height', LANE_H);
    var pts = (((cfg.automation || {})[param]) || []).map(function (k) { return { t: k.t, value: k.value }; })
      .sort(function (a, b) { return a.t - b.t; });
    var yOf = function (v) { return PAD + (1 - (v - def.min) / (def.max - def.min)) * (LANE_H - 2 * PAD); };
    var vOf = function (y) { var f = 1 - (y - PAD) / (LANE_H - 2 * PAD); return def.min + Math.max(0, Math.min(1, f)) * (def.max - def.min); };
    var roundV = function (v) { return param === 'pan' ? Math.round(v * 100) / 100 : Math.round(v * 10) / 10; };
    var dragIdx = -1, changed = false;

    function draw() {
      svg.innerHTML = '';
      var zero = document.createElementNS(NS, 'line');
      zero.setAttribute('x1', 0); zero.setAttribute('x2', W);
      zero.setAttribute('y1', yOf(0)); zero.setAttribute('y2', yOf(0));
      zero.setAttribute('stroke', '#64748b'); zero.setAttribute('stroke-dasharray', '4 4'); zero.setAttribute('stroke-width', 1);
      svg.appendChild(zero);
      if (pts.length) {
        var d = 'M0,' + yOf(pts[0].value);
        pts.forEach(function (k) { d += ' L' + (k.t * pxPerSec) + ',' + yOf(k.value); });
        d += ' L' + W + ',' + yOf(pts[pts.length - 1].value);
        var path = document.createElementNS(NS, 'path');
        path.setAttribute('d', d); path.setAttribute('fill', 'none');
        path.setAttribute('stroke', def.color); path.setAttribute('stroke-width', 2);
        svg.appendChild(path);
      }
      pts.forEach(function (k, i) {
        var c = document.createElementNS(NS, 'circle');
        c.setAttribute('cx', k.t * pxPerSec); c.setAttribute('cy', yOf(k.value)); c.setAttribute('r', 5);
        c.setAttribute('fill', def.color); c.setAttribute('stroke', '#fff'); c.setAttribute('stroke-width', 1.5);
        c.setAttribute('data-idx', i);
        c.addEventListener('dblclick', function (ev) { ev.stopPropagation(); pts.splice(i, 1); commit(); });
        svg.appendChild(c);
      });
    }
    function commit() {
      pts.sort(function (a, b) { return a.t - b.t; });
      for (var i = 1; i < pts.length; i++) if (pts[i].t <= pts[i - 1].t) pts[i].t = round3(pts[i - 1].t + 0.001);
      var other = param === 'gainDb' ? 'pan' : 'gainDb';
      var hasOther = !!(cfg.automation && cfg.automation[other] && cfg.automation[other].length);
      var automation = null;
      if (pts.length) { automation = {}; automation[param] = pts.map(function (k) { return { t: round3(k.t), value: roundV(k.value) }; }); }
      else if (hasOther) { automation = {}; automation[param] = null; }
      edit('setTrack', { trackId: rt.id, patch: { automation: automation } });
    }
    function local(ev) { var r = svg.getBoundingClientRect(); return { x: ev.clientX - r.left, y: ev.clientY - r.top }; }

    svg.addEventListener('pointerdown', function (ev) {
      if (ev.button !== 0) return;
      ev.preventDefault();
      var idx = ev.target.getAttribute && ev.target.tagName === 'circle' ? +ev.target.getAttribute('data-idx') : -1;
      var p = local(ev);
      changed = false;
      if (idx < 0) { pts.push({ t: Math.max(0, round3(p.x / pxPerSec)), value: roundV(vOf(p.y)) }); idx = pts.length - 1; changed = true; draw(); }
      dragIdx = idx; dragging = true;
      svg.setPointerCapture(ev.pointerId);
    });
    svg.addEventListener('pointermove', function (ev) {
      if (dragIdx < 0) return;
      var p = local(ev), k = pts[dragIdx];
      if (!k) return;
      k.t = Math.max(0, round3(p.x / pxPerSec));
      k.value = roundV(vOf(p.y));
      changed = true; draw();
    });
    function up() {
      if (dragIdx < 0) return;
      dragIdx = -1; dragging = false;
      if (changed) commit();
    }
    svg.addEventListener('pointerup', up);
    svg.addEventListener('pointercancel', up);
    draw();
    return svg;
  }

  function buildClip(clip, rt, cfg) {
    var color = ROLE_COLOR[cfg.role] || ROLE_COLOR.music;
    var c = document.createElement('div');
    c.className = 'clip' + (selClip === clip.id ? ' selected' : '');
    c.dataset.clip = clip.id;
    c.style.left = (clip.start * pxPerSec) + 'px';
    c.style.width = Math.max(6, clip.duration * pxPerSec) + 'px';
    c.style.borderColor = color;
    c.style.background = color + '24';
    c.title = clip.id + ' | start ' + clip.start + 's | in ' + clip.in + 's | dur ' + clip.duration.toFixed(2) + 's | ' + clip.gainDb + ' dB';
    var lbl = document.createElement('div');
    lbl.className = 'clip-label';
    lbl.textContent = clip.id + ' (' + clip.duration.toFixed(1) + 's)';
    c.appendChild(lbl);
    var cvs = document.createElement('canvas');
    cvs.height = 90;
    cvs.style.position = 'absolute';
    c.appendChild(cvs);
    ['h-l', 'h-r'].forEach(function (cls) { var h = document.createElement('div'); h.className = cls; h.dataset.mode = cls === 'h-l' ? 'trimL' : 'trimR'; c.appendChild(h); });
    var fi = document.createElement('div'); fi.className = 'fade-h'; fi.dataset.mode = 'fadeIn'; fi.style.left = (clip.fadeIn * pxPerSec) + 'px'; fi.title = 'Fade in ' + clip.fadeIn.toFixed(2) + 's (drag)';
    var fo = document.createElement('div'); fo.className = 'fade-h'; fo.dataset.mode = 'fadeOut'; fo.style.left = ((clip.duration - clip.fadeOut) * pxPerSec) + 'px'; fo.title = 'Fade out ' + clip.fadeOut.toFixed(2) + 's (drag)';
    c.appendChild(fi); c.appendChild(fo);
    c.addEventListener('pointerdown', function (e) {
      var modeAttr = e.target.dataset && e.target.dataset.mode;
      startClipDrag(e, c, clip, rt, modeAttr || 'move');
    });
    var lastView = '';
    c.redraw = function () {
      var full = Math.max(6, clip.duration * pxPerSec), left = clip.start * pxPerSec;
      var from = Math.max(0, el.scroll.scrollLeft - left - 300);
      var to = Math.min(full, el.scroll.scrollLeft + el.scroll.clientWidth - left + 300);
      var view = Math.round(from) + ':' + Math.round(to);
      if (to <= from || view === lastView) return;
      lastView = view;
      drawClip(cvs, clip, color, from, to, full);
    };
    return c;
  }

  function drawFades(ctx2, w, h, clip, from) {
    ctx2.strokeStyle = '#ffffffaa'; ctx2.lineWidth = 1;
    ctx2.save();
    ctx2.translate(-from, 0);
    if (clip.fadeIn > 0) {
      var x = Math.min(w, clip.fadeIn * pxPerSec);
      ctx2.fillStyle = 'rgba(0,0,0,0.35)';
      ctx2.beginPath(); ctx2.moveTo(0, 0); ctx2.lineTo(x, 0); ctx2.lineTo(0, h); ctx2.closePath(); ctx2.fill();
      ctx2.beginPath(); ctx2.moveTo(0, h); ctx2.lineTo(x, 0); ctx2.stroke();
    }
    if (clip.fadeOut > 0) {
      var x2 = Math.max(0, w - clip.fadeOut * pxPerSec);
      ctx2.fillStyle = 'rgba(0,0,0,0.35)';
      ctx2.beginPath(); ctx2.moveTo(w, 0); ctx2.lineTo(x2, 0); ctx2.lineTo(w, h); ctx2.closePath(); ctx2.fill();
      ctx2.beginPath(); ctx2.moveTo(x2, 0); ctx2.lineTo(w, h); ctx2.stroke();
    }
    ctx2.restore();
  }

  var peakRequests = new Map();
  function fetchPeaks(url) {
    if (!peakRequests.has(url)) {
      if (peakRequests.size > 200) peakRequests.delete(peakRequests.keys().next().value);
      peakRequests.set(url, fetch(url).then(function (r) { return r.ok ? r.json() : null; }).catch(function () { return null; }));
    }
    return peakRequests.get(url);
  }
  /* from/to/full are clip-relative pixels; the canvas covers only from..to. */
  async function drawClip(canvas, clip, color, from, to, full) {
    var span = clip.duration * clip.speed, width = Math.max(1, Math.round(to - from));
    var reversed = clip.config && clip.config.reverse;
    var a = from / full, b = to / full;
    var start = clip.in + (reversed ? 1 - b : a) * span;
    var bins = Math.min(4000, Math.max(24, Math.floor(width / 2)));
    var url = '/__api/peaks?src=' + encodeURIComponent(clip.src) + '&in=' + round3(start) + '&duration=' + round3((b - a) * span) + '&bins=' + bins;
    var data = await fetchPeaks(url);
    canvas.width = width;
    canvas.style.left = from + 'px';
    canvas.style.width = width + 'px';
    var ctx2 = canvas.getContext('2d');
    if (data) {
      ctx2.fillStyle = color;
      var mid = canvas.height / 2, maxH = canvas.height / 2 - 12;
      var peakList = reversed ? data.peaks.slice().reverse() : data.peaks;
      for (var i = 0; i < peakList.length; i++) {
        var x = (i / peakList.length) * width, h = Math.max(2, peakList[i] * maxH * 2);
        ctx2.fillRect(x, mid - h / 2, Math.max(1, width / peakList.length - 0.5), h);
      }
    }
    drawFades(ctx2, full, canvas.height, clip, from);
  }

  /* ---------- clip dragging ---------- */
  function startClipDrag(e, clipEl, clip, rt, dragMode) {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    selClip = clip.id; selMarker = null;
    document.querySelectorAll('.clip.selected').forEach(function (n) { n.classList.remove('selected'); });
    clipEl.classList.add('selected');
    var startX = e.clientX, startY = e.clientY;
    var orig = { start: clip.start, in: clip.in, duration: clip.duration, fadeIn: clip.fadeIn, fadeOut: clip.fadeOut };
    var cur = JSON.parse(JSON.stringify(orig)), targetTrack = rt.id, moved = false;
    var pts = snapPoints(clip.id);
    var lanesTop = el.lanes.getBoundingClientRect().top;
    var maxDur = clip.config && clip.config.loop ? Infinity : Math.max(0.05, (clip.sourceDuration - clip.in) / clip.speed);
    dragging = true;
    clipEl.setPointerCapture(e.pointerId);
    clipEl.classList.add('dragging');

    function apply() {
      clipEl.style.left = (cur.start * pxPerSec) + 'px';
      clipEl.style.width = Math.max(6, cur.duration * pxPerSec) + 'px';
      var fiH = clipEl.querySelector('[data-mode=fadeIn]'), foH = clipEl.querySelector('[data-mode=fadeOut]');
      fiH.style.left = (cur.fadeIn * pxPerSec) + 'px';
      foH.style.left = ((cur.duration - cur.fadeOut) * pxPerSec) + 'px';
    }
    function onMove(ev) {
      var dx = (ev.clientX - startX) / pxPerSec, free = ev.shiftKey || ev.altKey;
      if (Math.abs(ev.clientX - startX) > 2 || Math.abs(ev.clientY - startY) > 2) moved = true;
      if (dragMode === 'move') {
        var s1 = snapTime(orig.start + dx, pts, free), s2 = snapTime(orig.start + dx + orig.duration, pts, free) - orig.duration;
        var a = Math.abs(s1 - (orig.start + dx)), b = Math.abs(s2 - (orig.start + dx));
        cur.start = Math.max(0, free || !snapOn ? round3(orig.start + dx) : (a <= b ? s1 : round3(s2)));
        var idx = Math.floor((ev.clientY - lanesTop) / LANE_H);
        idx = Math.max(0, Math.min(S.check.tracks.length - 1, idx));
        targetTrack = S.check.tracks[idx].id;
        document.querySelectorAll('.lane').forEach(function (l) { l.classList.toggle('drop', l.dataset.track === targetTrack && targetTrack !== rt.id); });
      } else if (dragMode === 'trimL') {
        var ns = snapTime(orig.start + dx, pts, free);
        var delta = ns - orig.start;
        delta = Math.max(delta, -orig.start, -orig.in / clip.speed);
        delta = Math.min(delta, orig.duration - 0.05);
        cur.start = round3(orig.start + delta); cur.in = round3(orig.in + delta * clip.speed); cur.duration = round3(orig.duration - delta);
        cur.fadeIn = Math.min(cur.fadeIn, cur.duration); cur.fadeOut = Math.min(cur.fadeOut, cur.duration);
      } else if (dragMode === 'trimR') {
        var end = snapTime(orig.start + orig.duration + dx, pts, free);
        cur.duration = round3(Math.min(maxDur, Math.max(0.05, end - orig.start)));
        cur.fadeIn = Math.min(cur.fadeIn, cur.duration); cur.fadeOut = Math.min(cur.fadeOut, cur.duration);
      } else if (dragMode === 'fadeIn') {
        cur.fadeIn = round3(Math.max(0, Math.min(orig.duration, orig.fadeIn + dx)));
      } else if (dragMode === 'fadeOut') {
        cur.fadeOut = round3(Math.max(0, Math.min(orig.duration, orig.fadeOut - dx)));
      }
      apply();
    }
    async function onUp(ev) {
      clipEl.releasePointerCapture(ev.pointerId);
      clipEl.removeEventListener('pointermove', onMove);
      clipEl.removeEventListener('pointerup', onUp);
      clipEl.removeEventListener('pointercancel', onUp);
      document.querySelectorAll('.lane.drop').forEach(function (l) { l.classList.remove('drop'); });
      dragging = false;
      if (!moved) { renderTimeline(); return; }
      if (dragMode === 'move') {
        if (targetTrack !== rt.id || cur.start !== orig.start) {
          var args = { clipId: clip.id, start: cur.start };
          if (targetTrack !== rt.id) args.trackId = targetTrack;
          await edit('moveClip', args);
        } else renderTimeline();
      } else if (dragMode === 'trimL') {
        await edit('updateClip', { clipId: clip.id, patch: { start: cur.start, in: cur.in, duration: cur.duration, fadeIn: cur.fadeIn, fadeOut: cur.fadeOut } });
      } else if (dragMode === 'trimR') {
        await edit('updateClip', { clipId: clip.id, patch: { duration: cur.duration, fadeIn: cur.fadeIn, fadeOut: cur.fadeOut } });
      } else {
        var key = dragMode === 'fadeIn' ? 'fadeIn' : 'fadeOut', patch = {};
        patch[key] = cur[key];
        await edit('updateClip', { clipId: clip.id, patch: patch });
      }
    }
    clipEl.addEventListener('pointermove', onMove);
    clipEl.addEventListener('pointerup', onUp);
    clipEl.addEventListener('pointercancel', onUp);
  }

  /* ---------- markers ---------- */
  function renderMarkers() {
    el.regionShades.innerHTML = '';
    if (!S.mix) return;
    S.mix.markers.forEach(function (m) {
      var mk = document.createElement('div');
      mk.className = 'marker' + (selMarker === m.id ? ' selected' : '');
      mk.style.left = (m.t * pxPerSec) + 'px';
      var lbl = document.createElement('div');
      lbl.className = 'mk-label';
      lbl.textContent = m.label || m.id;
      mk.appendChild(lbl);
      mk.title = (m.label || m.id) + ' @ ' + m.t + 's' + (m.end !== undefined ? ' – ' + m.end + 's' : '') + ' (double-click to rename)';
      if (m.end !== undefined) {
        var endH = document.createElement('div');
        endH.className = 'mk-end';
        endH.style.left = ((m.end - m.t) * pxPerSec) + 'px';
        endH.dataset.mode = 'end';
        mk.appendChild(endH);
        var shade = document.createElement('div');
        shade.className = 'region-shade';
        shade.style.left = (m.t * pxPerSec) + 'px';
        shade.style.width = ((m.end - m.t) * pxPerSec) + 'px';
        el.regionShades.appendChild(shade);
      }
      mk.addEventListener('pointerdown', function (e) { startMarkerDrag(e, mk, m); });
      mk.addEventListener('dblclick', function (e) {
        e.stopPropagation();
        var name = prompt('Marker label', m.label || '');
        if (name !== null) edit('updateMarker', { markerId: m.id, patch: { label: name } });
      });
      el.ruler.appendChild(mk);
    });
  }
  function startMarkerDrag(e, mk, m) {
    e.preventDefault(); e.stopPropagation();
    selMarker = m.id; selClip = null;
    var isEnd = e.target.dataset && e.target.dataset.mode === 'end';
    var startX = e.clientX, orig = { t: m.t, end: m.end }, cur = { t: m.t, end: m.end }, moved = false;
    var pts = snapPoints(null);
    mk.setPointerCapture(e.pointerId);
    dragging = true;
    function onMove(ev) {
      var dx = (ev.clientX - startX) / pxPerSec;
      if (Math.abs(ev.clientX - startX) > 2) moved = true;
      if (isEnd) cur.end = Math.max(orig.t + 0.05, snapTime(orig.end + dx, pts, ev.shiftKey));
      else {
        var nt = Math.max(0, snapTime(orig.t + dx, pts, ev.shiftKey));
        cur.t = nt;
        if (orig.end !== undefined) cur.end = round3(orig.end + (nt - orig.t));
      }
      mk.style.left = (cur.t * pxPerSec) + 'px';
      var eh = mk.querySelector('.mk-end');
      if (eh && cur.end !== undefined) eh.style.left = ((cur.end - cur.t) * pxPerSec) + 'px';
    }
    async function onUp(ev) {
      mk.releasePointerCapture(ev.pointerId);
      mk.removeEventListener('pointermove', onMove); mk.removeEventListener('pointerup', onUp);
      dragging = false;
      if (!moved) { renderTimeline(); return; }
      var patch = { t: cur.t };
      if (cur.end !== undefined) patch.end = cur.end;
      await edit('updateMarker', { markerId: m.id, patch: patch });
    }
    mk.addEventListener('pointermove', onMove); mk.addEventListener('pointerup', onUp);
  }
  async function addMarker(region) {
    var m = { t: round3(playOffset), label: '' };
    if (region) m.end = round3(Math.min(totalDuration, playOffset + 5));
    if (region && m.end <= m.t) m.end = round3(m.t + 5);
    var res = await edit('addMarker', { marker: m });
    if (res) { selMarker = res.id; renderTimeline(); }
  }

  /* ---------- editing commands ---------- */
  function clipUnderPlayhead() {
    var hits = allClips().filter(function (x) { return x.clip.start < playOffset && playOffset < x.clip.start + x.clip.duration; });
    return hits.length ? hits[hits.length - 1].clip.id : null;
  }
  async function splitSelected() {
    var id = selClip || clipUnderPlayhead();
    if (!id) { status('Select a clip (or park the playhead on one) to split', true); return; }
    var r = await edit('splitClip', { clipId: id, at: round3(playOffset) });
    if (r) selClip = r.right;
    renderTimeline();
  }
  async function deleteSelected() {
    if (selClip) { var id = selClip; selClip = null; await edit('removeClip', { clipId: id }); }
    else if (selMarker) { var mid = selMarker; selMarker = null; await edit('removeMarker', { markerId: mid }); }
  }
  async function duplicateSelected() {
    if (!selClip) return;
    var f = findClip(selClip);
    var r = await edit('duplicateClip', { clipId: selClip, start: round3(f.clip.start + f.clip.duration) });
    if (r) { selClip = r.id; renderTimeline(); }
  }
  async function nudge(dt) {
    if (!selClip) return;
    var f = findClip(selClip);
    await edit('moveClip', { clipId: selClip, start: Math.max(0, round3(f.clip.start + dt)) });
  }

  /* ---------- spectrogram ---------- */
  function updateSpec() {
    el.specPanel.style.display = showSpec ? 'block' : 'none';
    if (!showSpec) return;
    el.specImg.style.width = (totalDuration * pxPerSec) + 'px';
    var text = JSON.stringify(S.raw || {});
    var key = text.split('').reduce(function (a, c) { return (a * 31 + c.charCodeAt(0)) | 0; }, 7);
    var src = '/__api/spectrogram?w=4000&h=160&k=' + key;
    if (el.specImg.getAttribute('src') === src) return;
    status('Building spectrogram (renders the mix once; long mixes take a while)…');
    el.specImg.onload = function () { status('Spectrogram ready'); };
    el.specImg.onerror = function () { status('Spectrogram failed', true); el.specImg.removeAttribute('src'); };
    el.specImg.src = src;
  }

  /* ---------- realtime engine ---------- */
  function computeActive() {
    var tracks = S.mix.tracks, byId = {}, children = {};
    tracks.forEach(function (t) { byId[t.id] = t; });
    function parentOf(t) { return t.output && t.output !== t.id ? byId[t.output] : undefined; }
    tracks.forEach(function (t) { var p = parentOf(t); if (p) (children[p.id] = children[p.id] || []).push(t); });
    var hasSolo = tracks.some(function (t) { return !t.mute && t.solo; });
    var soloAud = {};
    if (hasSolo) {
      var addDesc = function (id) { (children[id] || []).forEach(function (c) { if (!soloAud[c.id]) { soloAud[c.id] = 1; addDesc(c.id); } }); };
      tracks.forEach(function (t) {
        if (t.mute || !t.solo) return;
        addDesc(t.id);
        var cur = t, guard = {};
        while (cur && !guard[cur.id]) { guard[cur.id] = 1; soloAud[cur.id] = 1; cur = parentOf(cur); }
      });
    }
    var audible = function (t) { return !t.mute && (!hasSolo || soloAud[t.id]); };
    var clipCount = {};
    S.check.tracks.forEach(function (rt) { clipCount[rt.id] = rt.clips.length; });
    var memo = {};
    function hasSignal(t, stack) {
      if (memo[t.id] !== undefined) return memo[t.id];
      if (stack[t.id] || !audible(t)) return false;
      stack[t.id] = 1;
      var sig = (clipCount[t.id] || 0) > 0 || (children[t.id] || []).some(function (c) { return hasSignal(c, stack); });
      delete stack[t.id];
      memo[t.id] = sig;
      return sig;
    }
    function reaches(t, guard) {
      if (guard[t.id] || !audible(t)) return false;
      guard[t.id] = 1;
      var p = parentOf(t);
      return p ? reaches(p, guard) : true;
    }
    return { active: tracks.filter(function (t) { return hasSignal(t, {}) && reaches(t, {}); }), byId: byId, parentOf: parentOf, children: children };
  }

  function mkBiquad(type, f, q, gain) {
    var n = ctx.createBiquadFilter();
    n.type = type; n.frequency.value = f; n.Q.value = q || 0.707;
    if (gain !== undefined) n.gain.value = gain;
    return n;
  }
  function chainEq(eq, from) {
    var cur = from;
    if (!eq) return cur;
    var add = function (n) { cur.connect(n); cur = n; };
    if (eq.highpassHz) add(mkBiquad('highpass', eq.highpassHz, 0.707));
    if (eq.lowpassHz) add(mkBiquad('lowpass', eq.lowpassHz, 0.707));
    (eq.bands || []).forEach(function (b) { add(mkBiquad('peaking', b.frequencyHz, b.q, b.gainDb)); });
    return cur;
  }
  function chainComp(c, from) {
    if (!c || !c.enabled) return from;
    var comp = ctx.createDynamicsCompressor();
    comp.threshold.value = c.thresholdDb; comp.ratio.value = Math.min(20, c.ratio); comp.knee.value = 0;
    comp.attack.value = Math.min(1, c.attackMs / 1000); comp.release.value = Math.min(1, c.releaseMs / 1000);
    from.connect(comp);
    var mk = ctx.createGain(); mk.gain.value = dbToLin(c.makeupDb || 0);
    comp.connect(mk);
    return mk;
  }
  function makePan(p) {
    var inp = ctx.createGain(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    var gl = ctx.createGain(), gr = ctx.createGain();
    var k = panGains(p); gl.gain.value = k[0]; gr.gain.value = k[1];
    inp.channelCount = 2; inp.channelCountMode = 'explicit';
    inp.connect(split); split.connect(gl, 0); split.connect(gr, 1); gl.connect(merge, 0, 0); gr.connect(merge, 0, 1);
    return { input: inp, output: merge, gl: gl, gr: gr };
  }
  /* Schedule fn(t) as linear ramps between its breakpoints (t from t0..t1, starting at ctx time 'when'). */
  function scheduleRamps(param, fn, breaks, t0, t1, when) {
    var pts = [t0, t1].concat(breaks.filter(function (t) { return t > t0 && t < t1; })).sort(function (a, b) { return a - b; });
    param.cancelScheduledValues(0);
    param.setValueAtTime(fn(t0), 0);
    param.setValueAtTime(fn(t0), when);
    for (var i = 1; i < pts.length; i++) {
      var a = pts[i - 1], b = pts[i];
      if (b <= a) continue;
      var steps = Math.abs(fn(a) - fn(b)) < 1e-4 && Math.abs(fn((a + b) / 2) - fn(a)) < 1e-4 ? 1 : 24;
      for (var k = 1; k <= steps; k++) {
        var t = a + (b - a) * k / steps;
        param.linearRampToValueAtTime(fn(t), when + (t - t0));
      }
    }
  }
  function kfTimes(kfs) { return (kfs || []).map(function (k) { return k.t; }); }

  /* Long clips play straight from the source file, so nothing has to be converted or decoded first. */
  var STREAM_SECONDS = 600;
  function canStream(clip) {
    var cfg = clip.config || {};
    return clip.duration > STREAM_SECONDS && !clip.loop && !cfg.reverse && !(cfg.fx && cfg.fx.length);
  }
  function mediaEvent(a, name) {
    return new Promise(function (resolve, reject) {
      a.addEventListener(name, resolve, { once: true });
      a.addEventListener('error', function () { reject(new Error('cannot play ' + a.src)); }, { once: true });
    });
  }
  async function openStream(clip, offIn) {
    var a = new Audio();
    a.preload = 'auto';
    var meta = mediaEvent(a, 'loadedmetadata');
    a.src = '/' + clip.src.replace(/^\.\//, '').split('/').map(encodeURIComponent).join('/');
    await meta;
    a.playbackRate = clip.speed;
    var at = clip.in + offIn * clip.speed;
    if (at > 0) { var seeked = mediaEvent(a, 'seeked'); a.currentTime = at; await seeked; }
    return a;
  }
  function releaseStream(a) { a.pause(); a.removeAttribute('src'); a.load(); }

  function clipGainFn(clip) {
    var cfg = clip.config || {};
    var base = clip.gainDb || 0, kfs = cfg.automation && cfg.automation.gainDb;
    var fin = clip.fadeIn || 0, fout = clip.fadeOut || 0, dur = clip.duration;
    var cIn = CURVES[clip.fadeInCurve] || CURVES.tri, cOut = CURVES[clip.fadeOutCurve] || CURVES.tri;
    return function (t) {
      var db = base + (kfs ? kfValue(kfs, t) : 0);
      var v = dbToLin(db);
      if (fin > 0 && t < fin) v *= cIn(Math.max(0, t / fin));
      if (fout > 0 && t > dur - fout) v *= cOut(Math.max(0, (dur - t) / fout));
      return v;
    };
  }

  async function getBuffer(clip) {
    var cfg = clip.config || {};
    var ver = JSON.stringify([clip.in, clip.duration, clip.speed, clip.loop, cfg.eq, cfg.fx, cfg.reverse, cfg.removeDc, clip.normalizeGainDb, clip.src]);
    var key = clip.id + '|' + ver;
    if (bufferCache.has(key)) return bufferCache.get(key);
    var res = await fetch('/__api/clip-audio?id=' + encodeURIComponent(clip.id) + '&v=' + encodeURIComponent(String(ver.length) + ver.split('').reduce(function (a, c) { return (a * 31 + c.charCodeAt(0)) | 0; }, 7)));
    if (!res.ok) throw new Error('clip audio unavailable for ' + clip.id);
    var buf = await ctx.decodeAudioData(await res.arrayBuffer());
    if (bufferCache.size > 60) bufferCache.delete(bufferCache.keys().next().value);
    bufferCache.set(key, buf);
    return buf;
  }

  function buildMasterNodes() {
    var m = S.mix.master;
    var inp = ctx.createGain();
    var gain = ctx.createGain(); gain.gain.value = dbToLin(m.gainDb || 0);
    inp.connect(gain);
    var cur = chainEq(m.eq, gain);
    cur = chainComp(m.compressor, cur);
    if (m.limiter && m.limiter.enabled) {
      var lim = ctx.createDynamicsCompressor();
      lim.threshold.value = m.limiter.limitDb; lim.ratio.value = 20; lim.knee.value = 0; lim.attack.value = 0.001; lim.release.value = 0.05;
      cur.connect(lim); cur = lim;
    }
    var split = ctx.createChannelSplitter(2), aL = ctx.createAnalyser(), aR = ctx.createAnalyser();
    aL.fftSize = 1024; aR.fftSize = 1024;
    cur.connect(ctx.destination);
    cur.connect(split); split.connect(aL, 0); split.connect(aR, 1);
    return { input: inp, aL: aL, aR: aR };
  }

  async function startLive() {
    if (!S.mix || !S.check) return;
    if (!ctx) ctx = new (window.AudioContext || window.webkitAudioContext)();
    await ctx.resume();
    mode = 'live';
    var token = ++startToken;
    var act = computeActive();
    status('Buffering clips…');
    var buffers = new Map();
    try {
      for (var i = 0; i < S.check.tracks.length; i++) {
        var rt = S.check.tracks[i];
        if (!act.active.some(function (t) { return t.id === rt.id; })) continue;
        for (var j = 0; j < rt.clips.length; j++) {
          var c = rt.clips[j];
          if (c.start + c.duration <= playOffset) continue;
          if (canStream(c)) buffers.set(c.id, { media: await openStream(c, Math.max(0, playOffset - c.start)) });
          else buffers.set(c.id, await getBuffer(c));
        }
      }
    } catch (e) { status('Playback error: ' + e.message, true); return; }
    if (token !== startToken) {
      buffers.forEach(function (b) { if (b.media) releaseStream(b.media); });
      return;
    }

    var master = buildMasterNodes();
    g = { master: master, tracks: {}, ducks: [] };
    baseTime = ctx.currentTime + 0.12;
    offsetAtStart = playOffset;
    var T = function (mixT) { return baseTime + (mixT - offsetAtStart); };

    // track chains
    act.active.forEach(function (t) {
      var tin = ctx.createGain();
      var cur = chainEq(t.eq, tin);
      cur = chainComp(t.compressor, cur);
      var gain = ctx.createGain(); gain.gain.value = dbToLin(t.gainDb || 0);
      cur.connect(gain); cur = gain;
      var autoG = t.automation && t.automation.gainDb;
      var end = Math.max(offsetAtStart + 0.05, totalDuration);
      if (autoG) scheduleRamps(gain.gain, function (tt) { return dbToLin((t.gainDb || 0) + kfValue(autoG, tt)); }, kfTimes(autoG), offsetAtStart, end, baseTime);
      var pan = makePan(t.pan || 0);
      cur.connect(pan.input); cur = pan.output;
      var autoP = t.automation && t.automation.pan;
      if (autoP) {
        scheduleRamps(pan.gl.gain, function (tt) { return panGains(kfValue(autoP, tt))[0]; }, kfTimes(autoP), offsetAtStart, end, baseTime);
        scheduleRamps(pan.gr.gain, function (tt) { return panGains(kfValue(autoP, tt))[1]; }, kfTimes(autoP), offsetAtStart, end, baseTime);
      }
      var duck = ctx.createGain();
      cur.connect(duck); cur = duck;
      var an = ctx.createAnalyser(); an.fftSize = 1024;
      cur.connect(an);
      g.tracks[t.id] = { input: tin, gain: gain, pan: pan, duck: duck, analyser: an, out: cur, hasGainAuto: !!autoG, hasPanAuto: !!autoP, cfg: t };
    });
    // routing
    act.active.forEach(function (t) {
      var node = g.tracks[t.id], p = act.parentOf(t);
      if (p && g.tracks[p.id]) node.out.connect(g.tracks[p.id].input); else node.out.connect(master.input);
    });
    // clips
    S.check.tracks.forEach(function (rt) {
      var node = g.tracks[rt.id];
      if (!node) return;
      rt.clips.forEach(function (clip) {
        var clipEnd = clip.start + clip.duration;
        if (clipEnd <= offsetAtStart) return;
        var buf = buffers.get(clip.id);
        var cg = ctx.createGain();
        var offIn = Math.max(0, offsetAtStart - clip.start), remaining = clip.duration - offIn;
        var fn = clipGainFn(clip);
        var when = T(Math.max(clip.start, offsetAtStart));
        var breaks = kfTimes(clip.config && clip.config.automation && clip.config.automation.gainDb)
          .concat([clip.fadeIn || 0, clip.duration - (clip.fadeOut || 0)]);
        scheduleRamps(cg.gain, fn, breaks, offIn, clip.duration, when);
        var out = cg, cp = clip.config && clip.config.pan;
        if (cp) { var pn = makePan(cp); cg.connect(pn.input); out = pn.output; }
        out.connect(node.input);
        if (buf.media) {
          var media = buf.media, norm = ctx.createGain();
          norm.gain.value = dbToLin(clip.normalizeGainDb || 0);
          var tail = chainEq(clip.config && clip.config.eq, ctx.createMediaElementSource(media));
          tail.connect(norm); norm.connect(cg);
          var wait = Math.max(0, (when - ctx.currentTime) * 1000);
          var startTimer = setTimeout(function () { media.play().catch(function (e) { status('Playback error: ' + e.message, true); }); }, wait);
          var endTimer = setTimeout(function () { media.pause(); }, wait + remaining * 1000);
          srcNodes.push({ stop: function () { clearTimeout(startTimer); clearTimeout(endTimer); releaseStream(media); } });
        } else {
          var src = ctx.createBufferSource(); src.buffer = buf;
          src.connect(cg);
          src.start(when, Math.min(offIn, Math.max(0, buf.duration - 0.001)), Math.max(0.01, remaining));
          srcNodes.push(src);
        }
      });
    });
    // approximate sidechain ducking
    act.active.forEach(function (t) {
      duckList(t).forEach(function (d) {
        var srcNode = g.tracks[d.byTrack];
        if (srcNode && d.byTrack !== t.id) g.ducks.push({ target: g.tracks[t.id], source: srcNode, cfg: d, gr: 0, buf: new Float32Array(1024) });
      });
    });
    duckTimer = setInterval(duckTick, 20);
    playing = true;
    setBtn(el.playBtn, 'pause', 'Pause');
    status('Playing live preview');
    tick();
  }
  var startToken = 0, lastDuck = 0;

  function duckTick() {
    if (!g) return;
    var now = performance.now(), dt = Math.min(0.1, (now - (lastDuck || now - 20)) / 1000); lastDuck = now;
    var perTarget = new Map();
    g.ducks.forEach(function (d) {
      d.source.analyser.getFloatTimeDomainData(d.buf);
      var peak = 0;
      for (var i = 0; i < d.buf.length; i++) { var a = Math.abs(d.buf[i]); if (a > peak) peak = a; }
      var over = linToDb(peak) - d.cfg.thresholdDb;
      var target = over > 0 ? over * (1 - 1 / d.cfg.ratio) : 0;
      var tau = Math.max(0.001, (target > d.gr ? d.cfg.attackMs : d.cfg.releaseMs) / 1000);
      d.gr += (target - d.gr) * (1 - Math.exp(-dt / tau));
      perTarget.set(d.target, (perTarget.get(d.target) || 0) + d.gr - (d.cfg.makeupDb || 0));
    });
    perTarget.forEach(function (gr, target) { target.duck.gain.value = dbToLin(-gr); });
  }

  function stopSources() {
    startToken++;
    srcNodes.forEach(function (s) { try { s.stop(); } catch (e) { /* already stopped */ } });
    srcNodes = [];
    if (duckTimer) { clearInterval(duckTimer); duckTimer = null; }
    if (g) {
      try { g.master.input.disconnect(); } catch (e) { /* noop */ }
      Object.keys(g.tracks).forEach(function (id) { try { g.tracks[id].out.disconnect(); } catch (e) { /* noop */ } });
    }
    g = null;
  }

  function liveTrackGain(id, db) {
    var n = g && g.tracks[id];
    if (n && !n.hasGainAuto) n.gain.gain.value = dbToLin(db);
  }
  function liveTrackPan(id, p) {
    var n = g && g.tracks[id];
    if (n && !n.hasPanAuto) { var k = panGains(p); n.pan.gl.gain.value = k[0]; n.pan.gr.gain.value = k[1]; }
  }

  function currentPos() {
    if (mode === 'master' && masterAudio) return masterAudio.currentTime;
    if (ctx && g) return offsetAtStart + (ctx.currentTime - baseTime);
    return playOffset;
  }

  /* ---------- meters ---------- */
  var meterBuf = new Float32Array(1024), peakHold = { L: -120, R: -120 };
  function peakOf(an) {
    an.getFloatTimeDomainData(meterBuf);
    var p = 0;
    for (var i = 0; i < meterBuf.length; i++) { var a = Math.abs(meterBuf[i]); if (a > p) p = a; }
    return p;
  }
  function drawMasterMeter(pl, pr) {
    var c = el.masterMeter, x = c.getContext('2d'), w = c.width, h = c.height;
    x.clearRect(0, 0, w, h);
    [[pl, 2], [pr, 12]].forEach(function (pair) {
      var db = Math.max(-60, linToDb(pair[0])), frac = (db + 60) / 60;
      var grad = x.createLinearGradient(0, 0, w, 0);
      grad.addColorStop(0, '#22c55e'); grad.addColorStop(0.75, '#eab308'); grad.addColorStop(1, '#ef4444');
      x.fillStyle = '#111827'; x.fillRect(0, pair[1], w, 8);
      x.fillStyle = grad; x.fillRect(0, pair[1], w * frac, 8);
    });
  }
  function drawTrackMeters() {
    if (!g) return;
    document.querySelectorAll('.track-header').forEach(function (h) {
      var n = g.tracks[h.dataset.track], c = h.querySelector('canvas.track-meter');
      if (!c) return;
      var x = c.getContext('2d'); x.clearRect(0, 0, c.width, c.height);
      if (!n) return;
      var db = Math.max(-60, linToDb(peakOf(n.analyser))), frac = (db + 60) / 60;
      x.fillStyle = db > -3 ? '#ef4444' : db > -12 ? '#eab308' : '#22c55e';
      x.fillRect(0, c.height * (1 - frac), c.width, c.height * frac);
    });
  }

  function tick() {
    cancelAnimationFrame(rafId);
    var loop = function () {
      if (!playing) return;
      playOffset = currentPos();
      if (playOffset >= totalDuration) { stopPlayback(); return; }
      updatePlayheadUI();
      var sl = el.scroll, x = playOffset * pxPerSec;
      if (x > sl.scrollLeft + sl.clientWidth - 40 || x < sl.scrollLeft) sl.scrollLeft = Math.max(0, x - 80);
      if (g) {
        var pl = peakOf(g.master.aL), pr = peakOf(g.master.aR);
        drawMasterMeter(pl, pr);
        peakHold.L = Math.max(peakHold.L - 0.3, linToDb(pl)); peakHold.R = Math.max(peakHold.R - 0.3, linToDb(pr));
        drawTrackMeters();
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
  }

  /* ---------- transport ---------- */
  function pausePlayback() {
    if (!playing) return;
    playOffset = currentPos();
    playing = false;
    if (mode === 'master' && masterAudio) masterAudio.pause();
    stopSources();
    cancelAnimationFrame(rafId);
    setBtn(el.playBtn, 'play', 'Play');
    drawMasterMeter(0, 0);
    drawTrackMeters();
    updatePlayheadUI();
  }
  function stopPlayback() {
    pausePlayback();
    playing = false;
    playOffset = 0;
    if (masterAudio) { masterAudio.pause(); masterAudio.currentTime = 0; }
    setBtn(el.playBtn, 'play', 'Play');
    updatePlayheadUI();
  }
  function togglePlay() {
    if (playing) { pausePlayback(); return; }
    if (mode === 'master' && masterAudio) {
      masterAudio.currentTime = playOffset;
      masterAudio.play();
      playing = true; setBtn(el.playBtn, 'pause', 'Pause'); tick();
    } else startLive();
  }
  function seekTo(sec) {
    playOffset = Math.min(totalDuration, Math.max(0, sec));
    if (playing) {
      if (mode === 'master' && masterAudio) masterAudio.currentTime = playOffset;
      else { stopSources(); startLive(); }
    }
    updatePlayheadUI();
  }

  async function renderMasterPreview() {
    el.masterBtn.disabled = true; setBtn(el.masterBtn, 'render', 'Rendering…');
    status('Running FFmpeg mix, master chain and loudnorm…');
    try {
      var res = await post('/__api/render-preview', {});
      pausePlayback();
      masterAudio = new Audio(res.url);
      masterAudio.addEventListener('ended', stopPlayback);
      mode = 'master';
      el.masterBtn.classList.add('active');
      if (res.loudness) {
        lastMasterInfo = 'Master ' + res.loudness.integratedLufs.toFixed(1) + ' LUFS · TP ' + res.loudness.truePeakDbTp.toFixed(1) + ' dBTP · LRA ' + res.loudness.lra.toFixed(1);
        el.masterMeta.textContent = el.masterMeta.textContent.replace(/ · Master .*$/, '') + ' · ' + lastMasterInfo;
      }
      masterAudio.currentTime = playOffset;
      await masterAudio.play();
      playing = true; setBtn(el.playBtn, 'pause', 'Pause');
      status('Playing rendered FFmpeg master — press "Live" to return to live preview');
      $('liveBtn').style.display = '';
      tick();
    } catch (e) {
      status('Render error: ' + e.message, true);
    } finally {
      el.masterBtn.disabled = false; setBtn(el.masterBtn, 'render', 'Render Master Preview');
    }
  }
  function backToLive() {
    var was = playing;
    pausePlayback();
    mode = 'live'; masterAudio = null;
    el.masterBtn.classList.remove('active');
    $('liveBtn').style.display = 'none';
    if (was) startLive();
  }

  /* ---------- wiring ---------- */
  el.ruler.addEventListener('pointerdown', function (e) {
    if (e.target !== el.ruler && !e.target.classList.contains('tick')) return;
    var rect = el.ruler.getBoundingClientRect();
    seekTo((e.clientX - rect.left) / pxPerSec);
  });
  el.scroll.addEventListener('wheel', function (e) {
    if (!(e.ctrlKey || e.metaKey)) return;
    e.preventDefault();
    var rect = el.scroll.getBoundingClientRect();
    setPps(pxPerSec * (e.deltaY < 0 ? 1.15 : 1 / 1.15), e.clientX - rect.left);
  }, { passive: false });
  el.scroll.addEventListener('scroll', function () { el.trackHeaders.style.transform = 'translateY(' + (-el.scroll.scrollTop) + 'px)'; refreshView(); });
  window.addEventListener('resize', function () { renderTimeline(); });

  window.addEventListener('keydown', function (e) {
    var tag = e.target && e.target.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    var mod = e.metaKey || e.ctrlKey;
    if (e.code === 'Space') { e.preventDefault(); togglePlay(); }
    else if (mod && e.key.toLowerCase() === 'z') { e.preventDefault(); if (e.shiftKey) redo(); else undo(); }
    else if (mod && e.key.toLowerCase() === 'y') { e.preventDefault(); redo(); }
    else if (mod && e.key.toLowerCase() === 'd') { e.preventDefault(); duplicateSelected(); }
    else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSelected(); }
    else if (!mod && e.key.toLowerCase() === 's') splitSelected();
    else if (!mod && e.key === 'm') addMarker(false);
    else if (!mod && e.key === 'M') addMarker(true);
    else if (e.key === 'Home') seekTo(0);
    else if (e.key === 'ArrowLeft') { e.preventDefault(); selClip ? nudge(e.shiftKey ? -1 : -0.1) : seekTo(playOffset - (e.shiftKey ? 5 : 1)); }
    else if (e.key === 'ArrowRight') { e.preventDefault(); selClip ? nudge(e.shiftKey ? 1 : 0.1) : seekTo(playOffset + (e.shiftKey ? 5 : 1)); }
    else if (e.key === '=' || e.key === '+') setPps(pxPerSec * 1.25);
    else if (e.key === '-') setPps(pxPerSec / 1.25);
  });

  var wsProto = location.protocol === 'https:' ? 'wss://' : 'ws://';
  var ws = new WebSocket(wsProto + location.host + '/__ws');
  ws.onopen = function () { el.wsDot.classList.add('connected'); };
  ws.onclose = function () { el.wsDot.classList.remove('connected'); };
  ws.onmessage = function (e) {
    var msg = JSON.parse(e.data);
    if (msg.type === 'progress') { if (el.masterBtn.disabled) setBtn(el.masterBtn, 'render', 'Rendering ' + Math.round(msg.fraction * 100) + '%'); return; }
    if (msg.type !== 'reload') return;
    peakRequests.clear();
    clearTimeout(reloadTimer);
    reloadTimer = setTimeout(function () {
      if (dragging) return;
      if (mode === 'master') { mode = 'live'; masterAudio = null; el.masterBtn.classList.remove('active'); $('liveBtn').style.display = 'none'; }
      loadMix();
    }, 150);
  };

  window.studio = {
    seekTo: seekTo, togglePlay: togglePlay, stopPlayback: stopPlayback, setPps: setPps, fit: fitTimeline,
    zoomIn: function () { setPps(pxPerSec * 1.6); }, zoomOut: function () { setPps(pxPerSec / 1.6); },
    renderMaster: renderMasterPreview, live: backToLive, reload: loadMix,
    undo: undo, redo: redo, split: splitSelected, dup: duplicateSelected, del: deleteSelected,
    marker: function () { addMarker(false); }, region: function () { addMarker(true); },
    autoView: setAutoView,
    toggleSnap: function () { snapOn = !snapOn; el.snapBtn.classList.toggle('active', snapOn); },
    toggleSpec: function () { showSpec = !showSpec; el.specBtn.classList.toggle('active', showSpec); updateSpec(); },
    state: function () { return { raw: S.raw, selClip: selClip, selMarker: selMarker, undo: undoStack.length, redo: redoStack.length, playOffset: playOffset, pxPerSec: pxPerSec }; }
  };
  el.snapBtn.classList.add('active');
  loadMix().then(fitTimeline).catch(function (e) { status('Failed to load mix: ' + e.message, true); });
})();
`;

export function getStudioHtml(projectName: string): string {
  const safeName = escapeHtml(projectName);
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <title>Hyperaudio Studio — ${safeName}</title>
  <style>${STUDIO_CSS}</style>
</head>
<body>
  <header>
    <div class="brand">
      <span class="ws-dot" id="wsDot"></span>
      <span>Hyperaudio Studio</span>
      <span class="badge">${safeName}</span>
    </div>
    <div class="transport">
      <button onclick="studio.seekTo(0)" title="Go to start (Home)" aria-label="Go to start" data-icon="start"></button>
      <button class="primary" id="playBtn" onclick="studio.togglePlay()" title="Space" data-icon="play">Play</button>
      <button onclick="studio.stopPlayback()" data-icon="stop">Stop</button>
      <div class="timecode" id="timecode">00:00.00</div>
      <canvas id="masterMeter" width="120" height="22" title="Master level (L/R)"></canvas>
    </div>
    <div class="edit-tools">
      <button id="undoBtn" onclick="studio.undo()" title="Undo (Cmd/Ctrl+Z)" disabled data-icon="undo">Undo</button>
      <button id="redoBtn" onclick="studio.redo()" title="Redo (Cmd/Ctrl+Shift+Z)" disabled data-icon="redo">Redo</button>
      <button onclick="studio.split()" title="Split at playhead (S)" data-icon="split">Split</button>
      <button onclick="studio.dup()" title="Duplicate (Cmd/Ctrl+D)" data-icon="duplicate">Duplicate</button>
      <button onclick="studio.del()" title="Delete (Del)" data-icon="trash">Delete</button>
      <button onclick="studio.marker()" title="Marker at playhead (M)" data-icon="marker">+ Marker</button>
      <button onclick="studio.region()" title="Region at playhead (Shift+M)" data-icon="region">+ Region</button>
      <button id="snapBtn" onclick="studio.toggleSnap()" title="Snap to clip edges, markers, playhead (hold Shift to bypass)" data-icon="snap">Snap</button>
    </div>
    <div class="controls">
      <button onclick="studio.zoomOut()" title="Zoom out (-)" aria-label="Zoom out (-)" data-icon="zoomOut"></button>
      <button onclick="studio.zoomIn()" title="Zoom in (+)" aria-label="Zoom in (+)" data-icon="zoomIn"></button>
      <button onclick="studio.fit()" data-icon="fit">Fit</button>
      <button id="specBtn" onclick="studio.toggleSpec()" data-icon="spec">Spectrogram</button>
      <button id="liveBtn" onclick="studio.live()" style="display:none" data-icon="live">Live</button>
      <button id="masterBtn" onclick="studio.renderMaster()" data-icon="render">Render Master Preview</button>
      <button onclick="studio.reload()" data-icon="reload">Reload</button>
    </div>
  </header>
  <div id="issuesBar"></div>
  <div id="noticeBar"></div>
  <div class="workspace">
    <div class="headers">
      <div class="ruler-corner">Tracks</div>
      <div id="trackHeaders"></div>
    </div>
    <div class="timeline-scroll" id="scrollArea">
      <div class="timeline-inner" id="timelineInner">
        <div id="ruler"></div>
        <div id="regionShades"></div>
        <div id="lanes"></div>
        <div id="specPanel"><span class="spec-label">Spectrogram (mix)</span><img id="specImg" alt="spectrogram" /></div>
        <div id="playhead"></div>
      </div>
    </div>
  </div>
  <footer>
    <span id="statusText">Loading mix.json…</span>
    <span id="masterMeta"></span>
  </footer>
  <script>${STUDIO_JS}</script>
</body>
</html>`;
}
