// Step 2 — Trim panel: waveform, drag handles, preview playback, time inputs, fades.
import { formatTime, parseTime } from '../lib/download.js';
import { checkDuration, getPreset } from '../lib/formats.js';
import './trim-panel.css';

const MIN_GAP = 0.1; // seconds between start and end
const BAR_STEP = 4; // css px per waveform bar
const BAR_WIDTH = 2.5;
const FALLBACK = { accent: '#FF4D7E', idle: '#C9CBE0' };

let uid = 0;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const round2 = (x) => Math.round(x * 100) / 100;

const ICON_PLAY =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M8 5.5v13a1 1 0 0 0 1.52.85l10.4-6.5a1 1 0 0 0 0-1.7L9.52 4.65A1 1 0 0 0 8 5.5z" fill="currentColor"/></svg>';
const ICON_PAUSE =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>';
const ICON_WARN =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><path d="M12 3.5 2.8 19.5h18.4L12 3.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/><path d="M12 10v4.5M12 17.2v.1" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
const ICON_BLOCK =
  '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M6 6l12 12" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';

/**
 * Mount the trim panel.
 * @param {HTMLElement} root  #panel-trim
 * @returns {{destroy():void}}
 */
export function mount(root, { store, actions, t }) {
  const id = `trim${++uid}`;
  const host = root.querySelector('[data-trim-body], .card__body') || root;

  const el = document.createElement('div');
  el.className = 'trim-content';
  el.innerHTML = `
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
      </div>
      <div class="trim-actions">
        <button type="button" class="btn btn--secondary trim-play" data-el="play">
          <span class="trim-play__icon" data-el="playIcon"></span>
          <span data-el="playText"></span>
        </button>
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

  const resizeObs = typeof ResizeObserver === 'function' ? new ResizeObserver(() => drawWave()) : null;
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
    q.playText.textContent = t(playing ? 'trim.pause' : 'trim.play');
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
    q.playhead.hidden = true;
    if (was) updatePlayButton();
  }

  function tick() {
    if (!playing || !snap || !actx) return;
    const len = snap.end - snap.start;
    const elapsed = Math.max(0, actx.currentTime - t0);
    if (elapsed >= len) {
      stopPlayback();
      return;
    }
    const dur = snap.duration;
    q.playhead.style.left = `${((snap.start + elapsed) / dur) * 100}%`;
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
    const fadeIn = Math.min(s.trim.fadeIn || 0, len / 2);
    const fadeOut = Math.min(s.trim.fadeOut || 0, len / 2);

    const source = c.createBufferSource();
    source.buffer = media.audioBuffer;
    const g = c.createGain();
    source.connect(g);
    g.connect(c.destination);

    const now = c.currentTime + 0.03;
    const gp = g.gain;
    gp.setValueAtTime(fadeIn > 0 ? 0 : 1, now);
    if (fadeIn > 0) gp.linearRampToValueAtTime(1, now + fadeIn);
    if (fadeOut > 0) {
      gp.setValueAtTime(1, now + len - fadeOut);
      gp.linearRampToValueAtTime(0, now + len);
    }

    source.onended = () => {
      if (src === source) stopPlayback();
    };
    source.start(now, start, len);

    src = source;
    gainNode = g;
    t0 = now;
    snap = {
      buffer: media.audioBuffer,
      start,
      end,
      fadeIn: s.trim.fadeIn,
      fadeOut: s.trim.fadeOut,
      duration: media.duration,
    };
    playing = true;
    q.playhead.hidden = false;
    q.playhead.style.left = `${(start / media.duration) * 100}%`;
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
      }
    });
  }
  wireTimeInput(q.startInput, 'start');
  wireTimeInput(q.endInput, 'end');

  q.fadeIn.addEventListener('input', () => actions.setTrim({ fadeIn: Number(q.fadeIn.value) }));
  q.fadeOut.addEventListener('input', () => actions.setTrim({ fadeOut: Number(q.fadeOut.value) }));

  q.reset.addEventListener('click', () => {
    const dur = durationOf(store.get());
    if (!dur) return;
    actions.setTrim({ start: 0, end: dur, fadeIn: 0, fadeOut: 0 });
  });

  /* ------------------------------------------------------------------ */
  /* Rendering                                                           */
  /* ------------------------------------------------------------------ */
  function applyLabels() {
    q.hint.textContent = t('steps.locked');
    q.startLabel.textContent = t('trim.start');
    q.endLabel.textContent = t('trim.end');
    q.durLabel.textContent = t('trim.duration');
    q.fadeInLabel.textContent = t('trim.fadeIn');
    q.fadeOutLabel.textContent = t('trim.fadeOut');
    q.reset.textContent = t('trim.reset');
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
      if (
        !has ||
        media.audioBuffer !== snap.buffer ||
        start !== snap.start ||
        end !== snap.end ||
        fadeIn !== snap.fadeIn ||
        fadeOut !== snap.fadeOut
      ) {
        stopPlayback();
      }
    } else if (playing) {
      stopPlayback();
    }

    q.hint.hidden = has || decoding;
    // Hidden (via CSS) only when locked; the decoding skeleton lives inside .trim-main.
    q.main.setAttribute('aria-disabled', !has && !decoding ? 'true' : 'false');
    q.skeleton.hidden = !decoding;
    q.canvas.hidden = decoding;

    const disabled = !has || decoding;
    q.hStart.hidden = disabled;
    q.hEnd.hidden = disabled;
    q.play.disabled = disabled || !(media && media.audioBuffer);
    q.reset.disabled = disabled;
    q.startInput.disabled = disabled;
    q.endInput.disabled = disabled;
    q.fadeIn.disabled = disabled;
    q.fadeOut.disabled = disabled;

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

    // Numeric inputs (don't clobber what the user is typing)
    const active = document.activeElement;
    if (active !== q.startInput) q.startInput.value = has ? formatTime(start) : '';
    if (active !== q.endInput) q.endInput.value = has ? formatTime(end) : '';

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
    const fadeMax = has ? Math.min(5, Math.floor(Math.max(0, end - start) / 2 / 0.05 + 1e-9) * 0.05) : 5;
    const fadeMaxStr = String(Math.round(fadeMax * 100) / 100);
    q.fadeIn.max = fadeMaxStr;
    q.fadeOut.max = fadeMaxStr;
    if (Number(q.fadeIn.value) !== fadeIn) q.fadeIn.value = String(fadeIn);
    if (Number(q.fadeOut.value) !== fadeOut) q.fadeOut.value = String(fadeOut);
    q.fadeInVal.textContent = fmtFade(fadeIn);
    q.fadeOutVal.textContent = fmtFade(fadeOut);
    q.fadeIn.setAttribute('aria-valuetext', fmtFade(fadeIn));
    q.fadeOut.setAttribute('aria-valuetext', fmtFade(fadeOut));

    // Waveform
    if (media !== last.media || start !== last.start || end !== last.end) {
      last = { media, start, end };
      drawWave();
    }
  }

  applyLabels();
  render(store.get());
  drawWave();

  const unsubscribe = store.subscribe((s) => render(s));
  const onLang = () => {
    applyLabels();
    render(store.get());
  };
  window.addEventListener('langchange', onLang);

  /* ------------------------------------------------------------------ */
  function destroy() {
    unsubscribe();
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
