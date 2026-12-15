// Central app state. Panels never mutate this directly; they call actions.

// Minimal observable store.
// get()            -> current state
// set(patch)       -> shallow merge, notifies subscribers with (state, prev)
// update(fn)       -> fn(currentState) returns a patch, applied via set()
// subscribe(fn)    -> registers fn(state, prev); returns an unsubscribe function
export function createStore(initial = initialState) {
  let state = { ...initial };
  const listeners = new Set();

  function notify(prev) {
    for (const fn of [...listeners]) fn(state, prev);
  }

  return {
    get() {
      return state;
    },
    set(patch) {
      const prev = state;
      state = { ...state, ...patch };
      notify(prev);
    },
    update(fn) {
      this.set(fn(state));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
  };
}

// Every error code the app can put in `state.error.code` (the controller maps unknown codes to 'generic').
// 'app-*', 'save-denied' and 'write-settings-denied' come from the platform adapters (Android app).
export const ERROR_CODES = [
  'cors', 'http', 'not-media', 'unsupported-url', 'no-backend', 'backend', 'backend-auth',
  'helper-ytdlp', 'helper-blocked', 'helper-notfound', 'picker', 'decode', 'engine', 'memory', 'too-large', 'aborted', 'generic',
  'app-ytdlp', 'app-offline', 'app-busy', 'save-denied', 'write-settings-denied',
];

// Nested objects (trim, output) are replaced whole, never deep-merged.
export const initialState = {
  lang: 'th',
  theme: 'system',
  step: 'source', // 'source'|'trim'|'format'|'export'
  status: 'idle', // 'idle'|'fetching'|'decoding'|'ready'|'loading-engine'|'converting'|'done'|'error'
  source: null, // {blob,name,size,mime,ext,origin:'upload'|'direct'|'backend',url?}
  media: null, // {duration,sampleRate,channels,peaks:Float32Array,audioBuffer}
  trim: { start: 0, end: 0, fadeIn: 0, fadeOut: 0 },
  output: { presetId: 'full', format: 'mp3', bitrate: 192, sampleRate: 44100, normalize: false, filename: '' },
  progress: null, // {phase:'download'|'engine'|'decode'|'encode',ratio:0..1|null,loaded?,total?,connecting?:true (waiting for the local helper),starting?:true (asking the browser to launch the helper)}
  result: null, // {blob,url,filename,size,mime,format}
  // ErrorCode: see ERROR_CODES above (cors http not-media unsupported-url no-backend backend backend-auth helper-* picker decode engine memory too-large aborted generic app-ytdlp app-offline app-busy save-denied write-settings-denied)
  error: null, // {code:ErrorCode,where:'source'|'trim'|'format'|'export',detail?}
};
