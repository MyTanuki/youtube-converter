// Step 2 — Trim panel: waveform, drag handles, preview playback, time inputs, fades.
import { formatTime, parseTime } from '../lib/download.js';
import { checkDuration, getPreset } from '../lib/formats.js';
import './trim-panel.css';

const MIN_GAP = 0.1; // seconds between start and end
const BAR_STEP = 4; // css px per waveform bar
const BAR_WIDTH = 2.5;
const FALLBACK = { accent: '#FF4D7E', idle: '#C9CBE0' };
const NUDGE_STEP = 0.1; // compact nudge buttons, seconds per tap
const NUDGE_HOLD_DELAY = 400; // ms before press-and-hold starts repeating
const FADE_CYCLE = [1, 2, 3]; // compact fade chips: 0 -> 1 -> 2 -> 3 s -> 0
const MAX_FADE = 5;

let uid = 0;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const round2 = (x) => Math.round(x * 100) / 100;

const ICON_PLAY =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>';
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>';
// Compact-variant glyphs (24x24, stroke currentColor, 2px, round caps). Local on purpose: the
// shared icons module lands in the same wave, so this file does not import it.
const SVG_OPEN = '<svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">';
const ICON_MINUS = `${SVG_OPEN}<path d="M5 12h14"/></svg>`;
const ICON_PLUS = `${SVG_OPEN}<path d="M5 12h14M12 5v14"/></svg>`;
const ICON_FADE_IN = `${SVG_OPEN}<path d="M3 19 21 5v14z"/></svg>`;
const ICON_FADE_OUT = `${SVG_OPEN}<path d="M21 19 3 5v14z"/></svg>`;
const ICON_WARN =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3.5 2.8 19.5h18.4L12 3.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_BLOCK =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/**
 * Mount the trim panel.
 * @param {HTMLElement} root  #panel-trim
 * @param {{store:object, actions:object, t:Function, variant?:'full'|'compact'}} deps
 *   variant 'compact' = mobile shell: nudge buttons + fade chips instead of inputs + sliders.
 * @returns {{destroy():void}}
 */
export function mount(root, { store, actions, t, variant }) {
  const id = `trim${++uid}`;
  const compact = variant === 'compact';
  const host = root.querySelector('[data-trim-body], .card__body') || root;

  const el = document.createElement('div');
  el.className = compact ? 'trim-content trim-content--compact' : 'trim-content';
  el.innerHTML = compact
    ? `
    <p class="trim-hint" data-el="hint"></p>
    <div class="trim-main" data-el="main">
      <div class="trim-wave">
        <div class="trim-stage" data-el="stage">
          <canvas class="trim-canvas" data-el="canvas" aria-hidden="true"></canvas>
          <div class="trim-skeleton skeleton" data-el="skeleton" aria-hidden="true" hidden></div>
          <div class="trim-playhead" data-el="playhead" aria-hidden="true" hidden></div>
          <div class="trim-handle trim-handle--start" data-el="hStart" role="slider" tabindex="0" aria-orientation="horizontal" hidden></div>
          <div class="trim-handle trim-handle--end" data-el="hEnd" role="slider" tabindex="0" aria-orientation="horizontal" hidden></div>
        </div>
        <div class="trim-ruler" data-el="ruler" aria-hidden="true"></div>
      </div>
      <div class="trim-controls">
        <div class="trim-side trim-side--start" role="group" aria-labelledby="${id}-sl">
          <span class="trim-side__label" id="${id}-sl" data-el="startLabel"></span>
          <output class="trim-side__time" data-el="startText" aria-live="off"></output>
          <div class="trim-nudges">
            <button type="button" class="btn btn--secondary trim-nudge" data-el="startDec">${ICON_MINUS}</button>
            <button type="button" class="btn btn--secondary trim-nudge" data-el="startInc">${ICON_PLUS}</button>
          </div>
        </div>
        <button type="button" class="btn btn--secondary trim-play" data-el="play">
          <span class="trim-play__icon" data-el="playIcon"></span>
          <span class="visually-hidden" data-el="playText"></span>
        </button>
        <div class="trim-side trim-side--end" role="group" aria-labelledby="${id}-el">
          <span class="trim-side__label" id="${id}-el" data-el="endLabel"></span>
          <output class="trim-side__time" data-el="endText" aria-live="off"></output>
          <div class="trim-nudges">
            <button type="button" class="btn btn--secondary trim-nudge" data-el="endDec">${ICON_MINUS}</button>
            <button type="button" class="btn btn--secondary trim-nudge" data-el="endInc">${ICON_PLUS}</button>
          </div>
        </div>
      </div>
      <div class="trim-meta">
        <div class="trim-meta__len">
          <span class="label" id="${id}-dur-label" data-el="durLabel"></span>
          <output class="trim-duration" data-el="duration" aria-labelledby="${id}-dur-label"></output>
        </div>
        <output class="trim-clock" data-el="clock" aria-live="off"></output>
      </div>
      <div class="alert alert--warn trim-msg" data-el="msg" aria-live="polite" hidden>
        <span class="trim-msg__icon" data-el="msgIcon"></span>
        <span data-el="msgText"></span>
      </div>
      <div class="trim-chips">
        <button type="button" class="chip trim-chip" data-el="chipIn" aria-pressed="false">
          <span class="trim-chip__icon" aria-hidden="true">${ICON_FADE_IN}</span>
          <span class="trim-chip__text" data-el="chipInText"></span>
        </button>
        <button type="button" class="chip trim-chip" data-el="chipOut" aria-pressed="false">
          <span class="trim-chip__icon" aria-hidden="true">${ICON_FADE_OUT}</span>
          <span class="trim-chip__text" data-el="chipOutText"></span>
        </button>
      </div>
    </div>`
    : `
    <p class="trim-hint" data-el="hint"></p>
    <div class="trim-main" data-el="main">
      <div class="trim-wave">
        <div class="trim-stage" data-el="stage">
          <canvas class="trim-canvas" data-el="canvas" aria-hidden="true"></canvas>
          <div class="trim-skeleton skeleton" data-el="skeleton" aria-hidden="true" hidden></div>
          <div class="trim-playhead" data-el="playhead" aria-hidden="true" hidden></div>
          <div class="trim-handle trim-handle--start" data-el="hStart" role="slider" tabindex="0" aria-orientation="horizontal" hidden></div>
          <div class="trim-handle trim-handle--end" data-el="hEnd" role="slider" tabindex="0" aria-orientation="horizontal" hidden></div>
        </div>
        <div class="trim-ruler" data-el="ruler" aria-hidden="true"></div>
      </div>
      <div class="trim-actions">
        <button type="button" class="btn btn--secondary trim-play" data-el="play">
          <span class="trim-play__icon" data-el="playIcon"></span>
          <span data-el="playText"></span>
        </button>
        <output class="trim-clock" data-el="clock" aria-live="off"></output>
        <button type="button" class="btn btn--ghost trim-reset" data-el="reset"></button>
      </div>
      <div class="trim-times">
        <div class="field">
          <label class="label" for="${id}-start" data-el="startLabel"></label>
          <input class="input trim-time" id="${id}-start" data-el="startInput" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" />
        </div>
        <div class="field">
          <label class="label" for="${id}-end" data-el="endLabel"></label>
          <input class="input trim-time" id="${id}-end" data-el="endInput" type="text" inputmode="decimal" autocomplete="off" spellcheck="false" />
        </div>
        <div class="field trim-duration-field">
          <span class="label" id="${id}-dur-label" data-el="durLabel"></span>
          <output class="trim-duration" data-el="duration" aria-labelledby="${id}-dur-label"></output>
        </div>
        <div class="alert alert--warn trim-msg" data-el="msg" aria-live="polite" hidden>
          <span class="trim-msg__icon" data-el="msgIcon"></span>
          <span data-el="msgText"></span>
        </div>
      </div>
      <div class="trim-fades">
        <div class="field">
          <div class="trim-fade-head">
            <label class="label" for="${id}-fin" data-el="fadeInLabel"></label>
            <output class="trim-fade-val" data-el="fadeInVal" for="${id}-fin"></output>
          </div>
          <input class="range" id="${id}-fin" data-el="fadeIn" type="range" min="0" max="5" step="0.05" value="0" />
        </div>
        <div class="field">
          <div class="trim-fade-head">
            <label class="label" for="${id}-fout" data-el="fadeOutLabel"></label>
            <output class="trim-fade-val" data-el="fadeOutVal" for="${id}-fout"></output>
          </div>
          <input class="range" id="${id}-fout" data-el="fadeOut" type="range" min="0" max="5" step="0.05" value="0" />
        </div>
      </div>
    </div>`;
  host.appendChild(el);

  const q = {};
  el.querySelectorAll('[data-el]').forEach((n) => {
    q[n.dataset.el] = n;
  });
  const ctx2d = q.canvas.getContext('2d');

  /* ------------------------------------------------------------------ */
  /* Helpers                                                             */
  /* ------------------------------------------------------------------ */
  const durationOf = (s) => (s.media && s.media.duration > 0 ? s.media.duration : 0);
  const gapOf = (dur) => Math.min(MIN_GAP, dur / 2);
  // Largest allowed fade for a selection of `len` seconds: <= len / 2 and <= 5 s, on the 0.05 grid.
  const fadeMaxFor = (len) => Math.min(MAX_FADE, Math.floor(Math.max(0, len) / 2 / 0.05 + 1e-9) * 0.05);

  function setBound(which, value) {
    const s = store.get();
    const dur = durationOf(s);
    if (!dur) return;
    const { start, end } = s.trim;
    const gap = gapOf(dur);
    if (which === 'start') {
      const v = value <= 0 ? 0 : Math.min(round2(clamp(value, 0, end - gap)), end - gap);
      if (v !== start) actions.setTrim({ start: v });
    } else {
      const v = value >= dur ? dur : Math.max(round2(clamp(value, start + gap, dur)), start + gap);
      if (v !== end) actions.setTrim({ end: Math.min(v, dur) });
    }
  }

  /* ------------------------------------------------------------------ */
  /* Waveform drawing                                                    */
  /* ------------------------------------------------------------------ */
  let peakMax = 1;
  let peakMaxFor = null;

  function drawWave() {
    const s = store.get();
    const w = q.stage.clientWidth;
    const h = q.stage.clientHeight;
    if (!w || !h) return;
    const dpr = window.devicePixelRatio || 1;
    const pw = Math.round(w * dpr);
    const ph = Math.round(h * dpr);
    if (q.canvas.width !== pw || q.canvas.height !== ph) {
      q.canvas.width = pw;
      q.canvas.height = ph;
    }
    ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx2d.clearRect(0, 0, w, h);

    const cs = getComputedStyle(document.documentElement);
    const accent = cs.getPropertyValue('--accent').trim() || FALLBACK.accent;
    const idle = cs.getPropertyValue('--wave-idle').trim() || FALLBACK.idle;

    const media = s.media;
    const peaks = media && media.peaks;
    const dur = durationOf(s);
    if (!peaks || !peaks.length || !dur) {
      ctx2d.fillStyle = idle;
      ctx2d.globalAlpha = 0.6;
      ctx2d.fillRect(0, h / 2 - 1, w, 2);
      ctx2d.globalAlpha = 1;
      return;
    }

    if (peakMaxFor !== peaks) {
      peakMaxFor = peaks;
      let m = 0;
      for (let i = 0; i < peaks.length; i++) if (peaks[i] > m) m = peaks[i];
      peakMax = m > 0.0001 ? m : 1;
    }

    const { start, end } = s.trim;
    const bars = Math.max(1, Math.floor(w / BAR_STEP));
    const n = peaks.length;
    const maxH = h * 0.9;
    const useRound = typeof ctx2d.roundRect === 'function';
    const offset = (w - bars * BAR_STEP + (BAR_STEP - BAR_WIDTH)) / 2;

    for (let i = 0; i < bars; i++) {
      const a = Math.floor((i * n) / bars);
      const b = Math.max(a + 1, Math.floor(((i + 1) * n) / bars));
      let v = 0;
      for (let j = a; j < b && j < n; j++) if (peaks[j] > v) v = peaks[j];
      const bh = Math.max(2, (v / peakMax) * maxH);
      const tMid = ((i + 0.5) / bars) * dur;
      const inside = tMid >= start && tMid <= end;
      ctx2d.fillStyle = inside ? accent : idle;
      ctx2d.globalAlpha = inside ? 1 : 0.5;
      const x = offset + i * BAR_STEP;
      const y = (h - bh) / 2;
      if (useRound) {
        ctx2d.beginPath();
        ctx2d.roundRect(x, y, BAR_WIDTH, bh, BAR_WIDTH / 2);
        ctx2d.fill();
      } else {
        ctx2d.fillRect(x, y, BAR_WIDTH, bh);
      }
    }
    ctx2d.globalAlpha = 1;
  }

  /* ------------------------------------------------------------------ */
  /* Time ruler under the waveform                                       */
  /* ------------------------------------------------------------------ */
  const TICK_STEPS = [1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200];
  const LABEL_PX = 52; // minimum spacing between tick labels
  const fmtTick = (t) => {
    const s = Math.round(t);
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = s % 60;
    return h > 0
      ? `${h}:${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
      : `${m}:${String(sec).padStart(2, '0')}`;
  };
  let rulerKey = '';

  function drawRuler() {
    const dur = durationOf(store.get());
    const w = q.stage.clientWidth;
    const key = `${dur}|${w}`;
    if (key === rulerKey) return;
    rulerKey = key;
    q.ruler.textContent = '';
    if (!dur || !w) return;
    const step = TICK_STEPS.find((st) => (st / dur) * w >= LABEL_PX) || TICK_STEPS[TICK_STEPS.length - 1];
    const frag = document.createDocumentFragment();
    for (let t = 0; t <= dur + 1e-6; t += step) {
      const x = (t / dur) * w;
      if (w - x < 22 && t > 0) break; // would clip at the right edge
      const tick = document.createElement('span');
      tick.className = `trim-tick${t === 0 ? ' trim-tick--first' : ''}`;
      tick.style.left = `${(t / dur) * 100}%`;
      tick.textContent = fmtTick(t);
      frag.appendChild(tick);
    }
    q.ruler.appendChild(frag);
  }

  const resizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => {
    drawWave();
    drawRuler();
  }) : null;
  if (resizeObs) resizeObs.observe(q.stage);
  const onWinResize = () => drawWave(); // devicePixelRatio changes
  window.addEventListener('resize', onWinResize);

  // Theme changes: attribute switch on <html> or OS colour-scheme change.
  const themeObs = new MutationObserver(() => drawWave());
  themeObs.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'class', 'style'],
  });
  const mq = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
  const onMq = () => drawWave();
  if (mq) {
    if (mq.addEventListener) mq.addEventListener('change', onMq);
    else if (mq.addListener) mq.addListener(onMq);
  }

  /* ------------------------------------------------------------------ */
  /* Preview playback                                                    */
  /* ------------------------------------------------------------------ */
  let actx = null;
  let src = null;
  let gainNode = null;
  let playing = false;
  let raf = 0;
  let t0 = 0;
  let snap = null;

  function ensureAudioContext() {
    if (actx) return actx;
    const C = window.AudioContext || window.webkitAudioContext;
    if (!C) return null;
    actx = new C();
    return actx;
  }

  function updatePlayButton() {
    q.playIcon.innerHTML = playing ? ICON_PAUSE : ICON_PLAY;
    const label = t(playing ? 'trim.pause' : 'trim.play');
    q.playText.textContent = label;
    if (compact) q.play.setAttribute('data-tooltip', label); // icon-only in compact
  }

  function stopPlayback() {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    if (src) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      try {
        src.disconnect();
      } catch {
        /* noop */
      }
    }
    if (gainNode) {
      try {
        gainNode.disconnect();
      } catch {
        /* noop */
      }
    }
    src = null;
    gainNode = null;
    snap = null;
    const was = playing;
    playing = false;
    // Pause = stop: the playhead snaps back to the selection start, where the read-out also points
    const st = store.get();
    q.playhead.hidden = true;
    if (st.media && st.media.duration > 0) q.playhead.style.left = `${(st.trim.start / st.media.duration) * 100}%`;
    if (was) updatePlayButton();
    updateClock(st.trim.start);
  }

  // Current position (seconds into the track) of the running preview.
  const posNow = () => (snap && actx ? snap.from + Math.max(0, actx.currentTime - t0) : 0);

  function updateClock(pos) {
    const dur = durationOf(store.get());
    q.clock.textContent = dur ? `${formatTime(pos)} / ${formatTime(dur)}` : '';
  }

  function gainAt(pos, st) {
    const a = st.fadeIn > 0 ? clamp((pos - st.start) / st.fadeIn, 0, 1) : 1;
    const b = st.fadeOut > 0 ? clamp((st.end - pos) / st.fadeOut, 0, 1) : 1;
    return Math.min(a, b);
  }

  // (Re)schedule the fade envelope from the current position, so the selection can change mid-play.
  function scheduleGain(pos) {
    if (!gainNode || !actx || !snap) return;
    const len = snap.end - snap.start;
    const eff = {
      start: snap.start,
      end: snap.end,
      fadeIn: Math.min(snap.fadeIn || 0, len / 2),
      fadeOut: Math.min(snap.fadeOut || 0, len / 2),
    };
    const gp = gainNode.gain;
    const now = actx.currentTime;
    gp.cancelScheduledValues(now);
    gp.setValueAtTime(gainAt(pos, eff), now);
    const tIn = eff.start + eff.fadeIn;
    if (eff.fadeIn > 0 && pos < tIn) gp.linearRampToValueAtTime(1, now + (tIn - pos));
    if (eff.fadeOut > 0) {
      const tOut = eff.end - eff.fadeOut;
      if (pos < tOut) gp.setValueAtTime(1, now + (tOut - pos));
      gp.linearRampToValueAtTime(0, now + Math.max(0, eff.end - pos));
    }
  }

  // Selection changed while playing: keep the sound going and just move the end / fades.
  function liveUpdate(start, end, fadeIn, fadeOut) {
    const pos = posNow();
    if (end <= pos + 0.02) {
      stopPlayback(); // the End handle was dragged behind the playhead
      return;
    }
    if (start > pos) {
      startPlayback(); // the Start handle was dragged ahead of the playhead: replay from it
      return;
    }
    snap.start = start;
    snap.end = end;
    snap.fadeIn = fadeIn;
    snap.fadeOut = fadeOut;
    try {
      src.stop(actx.currentTime + (end - pos));
    } catch {
      /* noop */
    }
    scheduleGain(pos);
  }

  function tick() {
    if (!playing || !snap || !actx) return;
    const pos = posNow();
    if (pos >= snap.end) {
      stopPlayback();
      return;
    }
    q.playhead.style.left = `${(pos / snap.duration) * 100}%`;
    updateClock(pos);
    raf = requestAnimationFrame(tick);
  }

  function startPlayback() {
    const s = store.get();
    const media = s.media;
    if (!media || !media.audioBuffer) return;
    stopPlayback();
    const c = ensureAudioContext();
    if (!c) return;
    if (c.state === 'suspended') c.resume().catch(() => {});

    const { start, end } = s.trim;
    const len = end - start;
    if (!(len > 0)) return;

    const source = c.createBufferSource();
    source.buffer = media.audioBuffer;
    const g = c.createGain();
    source.connect(g);
    g.connect(c.destination);

    const now = c.currentTime + 0.03;
    source.onended = () => {
      if (src === source) stopPlayback();
    };
    // No fixed length: the end can move while it plays; stop() is re-timed on every change.
    source.start(now, start);
    source.stop(now + len);

    src = source;
    gainNode = g;
    t0 = now;
    snap = {
      buffer: media.audioBuffer,
      from: start,
      start,
      end,
      fadeIn: s.trim.fadeIn,
      fadeOut: s.trim.fadeOut,
      duration: media.duration,
    };
    scheduleGain(start);
    playing = true;
    q.playhead.hidden = false;
    q.playhead.style.left = `${(start / media.duration) * 100}%`;
    updateClock(start);
    updatePlayButton();
    raf = requestAnimationFrame(tick);
  }

  function togglePlayback() {
    if (playing) stopPlayback();
    else startPlayback();
  }

  q.play.addEventListener('click', togglePlayback);

  /* ------------------------------------------------------------------ */
  /* Handles: pointer + keyboard                                         */
  /* ------------------------------------------------------------------ */
  let drag = null;

  function timeFromX(clientX) {
    const rect = q.stage.getBoundingClientRect();
    const dur = durationOf(store.get());
    if (!rect.width || !dur) return 0;
    return ((clientX - rect.left) / rect.width) * dur;
  }

  function beginDrag(which, e, jump) {
    const s = store.get();
    if (!durationOf(s)) return;
    const handle = which === 'start' ? q.hStart : q.hEnd;
    const tAt = timeFromX(e.clientX);
    drag = { which, id: e.pointerId, handle, offset: jump ? 0 : tAt - s.trim[which] };
    try {
      handle.setPointerCapture(e.pointerId);
    } catch {
      /* noop */
    }
    handle.classList.add('is-dragging');
    handle.focus({ preventScroll: true });
    if (jump) setBound(which, tAt);
  }

  function endDrag(e) {
    if (!drag || (e && e.pointerId !== drag.id)) return;
    drag.handle.classList.remove('is-dragging');
    try {
      drag.handle.releasePointerCapture(drag.id);
    } catch {
      /* noop */
    }
    drag = null;
  }

  function wireHandle(handle, which) {
    handle.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      beginDrag(which, e, false);
    });
    handle.addEventListener('pointermove', (e) => {
      if (!drag || e.pointerId !== drag.id || drag.handle !== handle) return;
      setBound(which, timeFromX(e.clientX) - drag.offset);
    });
    handle.addEventListener('pointerup', endDrag);
    handle.addEventListener('pointercancel', endDrag);
    handle.addEventListener('lostpointercapture', endDrag);

    handle.addEventListener('keydown', (e) => {
      const s = store.get();
      const dur = durationOf(s);
      if (!dur) return;
      const cur = s.trim[which];
      const step = e.shiftKey ? 1 : 0.1;
      let next = null;
      switch (e.key) {
        case 'ArrowLeft':
        case 'ArrowDown':
          next = cur - step;
          break;
        case 'ArrowRight':
        case 'ArrowUp':
          next = cur + step;
          break;
        case 'PageDown':
          next = cur - 1;
          break;
        case 'PageUp':
          next = cur + 1;
          break;
        case 'Home':
          next = which === 'start' ? 0 : s.trim.start + gapOf(dur);
          break;
        case 'End':
          next = which === 'start' ? s.trim.end - gapOf(dur) : dur;
          break;
        case ' ':
        case 'Spacebar':
          e.preventDefault();
          togglePlayback();
          return;
        default:
          return;
      }
      e.preventDefault();
      setBound(which, next);
    });
  }
  wireHandle(q.hStart, 'start');
  wireHandle(q.hEnd, 'end');

  // Pressing the waveform itself jumps the nearest handle there and keeps dragging.
  q.stage.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.trim-handle')) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const s = store.get();
    if (!durationOf(s) || s.status === 'decoding') return;
    e.preventDefault();
    const tAt = timeFromX(e.clientX);
    const which =
      Math.abs(tAt - s.trim.start) <= Math.abs(tAt - s.trim.end) ? 'start' : 'end';
    beginDrag(which, e, true);
  });

  /* ------------------------------------------------------------------ */
  /* Numeric inputs, fades, reset                                        */
  /* ------------------------------------------------------------------ */
  function wireTimeInput(input, which) {
    input.addEventListener('change', () => {
      const parsed = parseTime(input.value);
      if (parsed !== null && Number.isFinite(parsed)) setBound(which, parsed);
      input.value = formatTime(store.get().trim[which]); // normalise / revert if invalid
    });
    // render() skips the focused input, so resync it when focus leaves
    input.addEventListener('blur', () => {
      const s = store.get();
      if (durationOf(s) > 0) input.value = formatTime(s.trim[which]);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        input.value = formatTime(store.get().trim[which]);
        return;
      }
      // Arrow Up/Down nudge the time (0.1 s; Shift = 1 s), like the handles' arrow keys.
      const dir = e.key === 'ArrowUp' ? 1 : e.key === 'ArrowDown' ? -1 : 0;
      if (!dir || e.altKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      const s = store.get();
      if (!durationOf(s)) return;
      const typed = parseTime(input.value); // honour a value typed but not yet committed
      const base = typed !== null && Number.isFinite(typed) ? typed : s.trim[which];
      setBound(which, base + dir * (e.shiftKey ? 1 : 0.1));
      input.value = formatTime(store.get().trim[which]);
    });
  }

  if (!compact) {
    wireTimeInput(q.startInput, 'start');
    wireTimeInput(q.endInput, 'end');

    q.fadeIn.addEventListener('input', () => actions.setTrim({ fadeIn: Number(q.fadeIn.value) }));
    q.fadeOut.addEventListener('input', () => actions.setTrim({ fadeOut: Number(q.fadeOut.value) }));

    q.reset.addEventListener('click', () => {
      const dur = durationOf(store.get());
      if (!dur) return;
      actions.setTrim({ start: 0, end: dur, fadeIn: 0, fadeOut: 0 });
    });
  }

  /* ------------------------------------------------------------------ */
  /* Compact variant: nudge buttons (tap + press-and-hold) and fade chips */
  /* ------------------------------------------------------------------ */
  const holds = new Set(); // stop() of every nudge button, so destroy()/disable can clear timers

  function stopAllHolds() {
    holds.forEach((stop) => stop());
  }

  function wireNudge(btn, which, dir) {
    let timer = 0;
    let active = false;
    let count = 0;
    let pointerId = null;
    let kbd = false; // a keydown already handled this activation (suppresses the synthesized click)

    // One step; returns false when the bound did not move (limit reached or no media).
    const bump = () => {
      const s = store.get();
      if (!durationOf(s)) return false;
      const before = s.trim[which];
      setBound(which, before + dir * NUDGE_STEP);
      return store.get().trim[which] !== before;
    };
    const stop = () => {
      clearTimeout(timer);
      timer = 0;
      active = false;
      count = 0;
      pointerId = null;
    };
    const repeat = () => {
      if (!active) return;
      if (!bump()) {
        stop(); // reached the limit: nothing more to repeat
        return;
      }
      count++;
      timer = setTimeout(repeat, count < 6 ? 80 : count < 16 ? 50 : 30); // accelerates
    };
    holds.add(stop);

    btn.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (btn.disabled) return;
      stop();
      active = true;
      pointerId = e.pointerId;
      bump();
      timer = setTimeout(repeat, NUDGE_HOLD_DELAY);
    });
    const release = (e) => {
      if (pointerId !== null && e && e.pointerId !== pointerId) return;
      stop();
    };
    btn.addEventListener('pointerup', release);
    btn.addEventListener('pointercancel', release);
    btn.addEventListener('pointerleave', release);
    btn.addEventListener('lostpointercapture', release);
    btn.addEventListener('blur', () => {
      stop();
      kbd = false;
    });
    // No long-press context menu on touch (it would cancel the hold)
    btn.addEventListener('contextmenu', (e) => e.preventDefault());

    // Keyboard: every keydown (incl. the OS key-repeat while held) is one step.
    btn.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return;
      e.preventDefault();
      kbd = true;
      if (!btn.disabled) bump();
    });
    btn.addEventListener('keyup', () => {
      setTimeout(() => {
        kbd = false;
      }, 0); // after the click the browser may still synthesize on keyup
    });
    // Assistive-tech activation (no pointer, no key): detail === 0 and no keydown seen.
    btn.addEventListener('click', (e) => {
      if (e.detail !== 0 || kbd) return;
      bump();
    });
  }

  // Cycle 0 -> 1 -> 2 -> 3 s -> 0, clamped to the fade rule (<= selection / 2, <= 5 s).
  function cycleFade(key) {
    const s = store.get();
    if (!durationOf(s)) return;
    const cur = s.trim[key];
    const max = fadeMaxFor(s.trim.end - s.trim.start);
    const next = FADE_CYCLE.find((v) => v > cur + 1e-6);
    let v = next === undefined ? 0 : Math.min(next, max);
    if (v > 0 && v <= cur + 1e-6) v = 0; // cannot grow any further: wrap around
    actions.setTrim({ [key]: round2(v) });
  }

  function renderChip(btn, textEl, kind, labelKey, value, disabled) {
    // the unit comes from the locale (m.fade.value = '{value} s' / '{value} วิ')
    const valueText = value > 0 ? t('m.fade.value', { value: round2(value) }) : null;
    const text = valueText ? t(`trim.fadeChip.${kind}`, { value: valueText }) : t('trim.fadeChip.off');
    textEl.textContent = text;
    btn.setAttribute('aria-pressed', value > 0 ? 'true' : 'false');
    // The glyph is decorative, so name the chip by what it controls plus its value.
    btn.setAttribute('aria-label', `${t(labelKey)}: ${valueText || t('trim.fadeChip.off')}`);
    btn.setAttribute('data-tooltip', t(labelKey));
    btn.disabled = disabled;
  }

  if (compact) {
    wireNudge(q.startDec, 'start', -1);
    wireNudge(q.startInc, 'start', 1);
    wireNudge(q.endDec, 'end', -1);
    wireNudge(q.endInc, 'end', 1);
    q.chipIn.addEventListener('click', () => cycleFade('fadeIn'));
    q.chipOut.addEventListener('click', () => cycleFade('fadeOut'));
  }

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */
  function applyLabels() {
    q.hint.textContent = t('steps.locked');
    q.startLabel.textContent = t('trim.start');
    q.endLabel.textContent = t('trim.end');
    q.durLabel.textContent = t('trim.duration');
    if (compact) {
      const nudges = [
        [q.startDec, 'trim.nudge.startEarlier'],
        [q.startInc, 'trim.nudge.startLater'],
        [q.endDec, 'trim.nudge.endEarlier'],
        [q.endInc, 'trim.nudge.endLater'],
      ];
      for (const [b, key] of nudges) {
        const text = t(key);
        b.setAttribute('aria-label', text);
        b.setAttribute('data-tooltip', text);
      }
    } else {
      q.fadeInLabel.textContent = t('trim.fadeIn');
      q.fadeOutLabel.textContent = t('trim.fadeOut');
      q.reset.textContent = t('trim.reset');
    }
    q.hStart.setAttribute('aria-label', t('trim.handleStart'));
    q.hEnd.setAttribute('aria-label', t('trim.handleEnd'));
    updatePlayButton();
  }

  // 1 decimal normally; 2 when the value is not a multiple of 0.1 (e.g. a clamped 0.75 s)
  const fmtFade = (v) => {
    const n = Math.round(Number(v) * 100) / 100;
    const tenth = Math.abs(n * 10 - Math.round(n * 10)) < 1e-6;
    return `${n.toFixed(tenth ? 1 : 2)} s`;
  };

  let last = { media: null, start: NaN, end: NaN };

  function render(s) {
    const media = s.media;
    const dur = durationOf(s);
    const has = dur > 0;
    const decoding = s.status === 'decoding';
    const { start, end, fadeIn, fadeOut } = s.trim;

    // Stop preview if the source or selection changed underneath it.
    if (playing && snap) {
      if (!has || media.audioBuffer !== snap.buffer) {
        stopPlayback();
      } else if (
        start !== snap.start ||
        end !== snap.end ||
        fadeIn !== snap.fadeIn ||
        fadeOut !== snap.fadeOut
      ) {
        liveUpdate(start, end, fadeIn, fadeOut);
      }
    } else if (playing) {
      stopPlayback();
    }
    if (!playing) updateClock(start);

    q.hint.hidden = has || decoding;
    // Hidden (via CSS) only when locked; the decoding skeleton lives inside .trim-main.
    q.main.setAttribute('aria-disabled', !has && !decoding ? 'true' : 'false');
    q.skeleton.hidden = !decoding;
    q.canvas.hidden = decoding;

    const disabled = !has || decoding;
    q.hStart.hidden = disabled;
    q.hEnd.hidden = disabled;
    q.play.disabled = disabled || !(media && media.audioBuffer);
    if (compact) {
      for (const b of [q.startDec, q.startInc, q.endDec, q.endInc]) b.disabled = disabled;
      if (disabled) stopAllHolds();
    } else {
      q.reset.disabled = disabled;
      q.startInput.disabled = disabled;
      q.endInput.disabled = disabled;
      q.fadeIn.disabled = disabled;
      q.fadeOut.disabled = disabled;
    }

    // Handles (positions + ARIA)
    if (has) {
      const gap = gapOf(dur);
      q.hStart.style.left = `${(start / dur) * 100}%`;
      q.hEnd.style.left = `${(end / dur) * 100}%`;
      q.hStart.style.zIndex = start / dur > 0.5 ? '4' : '2';
      q.hStart.setAttribute('aria-valuemin', '0');
      q.hStart.setAttribute('aria-valuemax', String(round2(Math.max(0, end - gap))));
      q.hStart.setAttribute('aria-valuenow', String(round2(start)));
      q.hStart.setAttribute('aria-valuetext', formatTime(start));
      q.hEnd.setAttribute('aria-valuemin', String(round2(Math.min(dur, start + gap))));
      q.hEnd.setAttribute('aria-valuemax', String(round2(dur)));
      q.hEnd.setAttribute('aria-valuenow', String(round2(end)));
      q.hEnd.setAttribute('aria-valuetext', formatTime(end));
    }

    if (compact) {
      // Read-only time text between the nudge buttons
      q.startText.textContent = has ? formatTime(start) : '–';
      q.endText.textContent = has ? formatTime(end) : '–';
    } else {
      // Numeric inputs (don't clobber what the user is typing)
      const active = document.activeElement;
      if (active !== q.startInput) q.startInput.value = has ? formatTime(start) : '';
      if (active !== q.endInput) q.endInput.value = has ? formatTime(end) : '';
    }

    // Duration read-out + limit warning
    const len = has ? Math.max(0, end - start) : 0;
    q.duration.textContent = has ? formatTime(len) : '–';
    let level = 'ok';
    let messageKey = null;
    if (has) {
      const chk = checkDuration(s.output.presetId, len);
      level = chk.level || 'ok';
      messageKey = chk.messageKey || null;
    }
    q.duration.classList.toggle('trim-duration--warn', level === 'warn');
    q.duration.classList.toggle('trim-duration--block', level === 'block');
    if (level === 'ok' || !messageKey) {
      q.msg.hidden = true;
      q.msgText.textContent = '';
    } else {
      const preset = getPreset(s.output.presetId);
      const soft = preset && preset.defaultDuration != null ? preset.defaultDuration : null;
      const hard = preset && preset.maxDuration != null ? preset.maxDuration : null;
      q.msg.hidden = false;
      q.msg.classList.toggle('alert--warn', level === 'warn');
      q.msg.classList.toggle('alert--error', level === 'block');
      q.msgIcon.innerHTML = level === 'block' ? ICON_BLOCK : ICON_WARN;
      q.msgText.textContent = t(messageKey, {
        limit: level === 'block' ? hard : soft,
        max: hard,
        seconds: Math.round(len * 10) / 10,
      });
    }

    // Fades: the slider range follows the selection (fade <= (end-start)/2, <= 5 s); set max first
    if (compact) {
      renderChip(q.chipIn, q.chipInText, 'in', 'trim.fadeIn', fadeIn, disabled);
      renderChip(q.chipOut, q.chipOutText, 'out', 'trim.fadeOut', fadeOut, disabled);
    } else {
      const fadeMax = has ? fadeMaxFor(end - start) : 5;
      const fadeMaxStr = String(Math.round(fadeMax * 100) / 100);
      q.fadeIn.max = fadeMaxStr;
      q.fadeOut.max = fadeMaxStr;
      if (Number(q.fadeIn.value) !== fadeIn) q.fadeIn.value = String(fadeIn);
      if (Number(q.fadeOut.value) !== fadeOut) q.fadeOut.value = String(fadeOut);
      q.fadeInVal.textContent = fmtFade(fadeIn);
      q.fadeOutVal.textContent = fmtFade(fadeOut);
      q.fadeIn.setAttribute('aria-valuetext', fmtFade(fadeIn));
      q.fadeOut.setAttribute('aria-valuetext', fmtFade(fadeOut));
    }

    // Waveform
    if (media !== last.media || start !== last.start || end !== last.end) {
      last = { media, start, end };
      drawWave();
    }
    drawRuler();
  }

  applyLabels();
  render(store.get());
  drawWave();
  drawRuler();

  const unsubscribe = store.subscribe((s) => render(s));
  const onLang = () => {
    applyLabels();
    render(store.get());
  };
  window.addEventListener('langchange', onLang);

  /* ------------------------------------------------------------------ */
  function destroy() {
    unsubscribe();
    stopAllHolds();
    holds.clear();
    window.removeEventListener('langchange', onLang);
    window.removeEventListener('resize', onWinResize);
    if (resizeObs) resizeObs.disconnect();
    themeObs.disconnect();
    if (mq) {
      if (mq.removeEventListener) mq.removeEventListener('change', onMq);
      else if (mq.removeListener) mq.removeListener(onMq);
    }
    stopPlayback();
    if (actx) {
      const c = actx;
      actx = null;
      c.close().catch(() => {});
    }
    el.remove();
  }

  return { destroy };
}
