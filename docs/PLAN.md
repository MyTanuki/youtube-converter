# ToneCut — video/audio → audio & ringtone converter (GitHub Pages)

Frozen implementation spec. All implementers read this. Do not change contracts; if you need a new i18n key, report it to the integrator (T8) in your final message.

## Architecture
- Vite + plain JS ES modules (named exports only), deployed to GitHub Pages by Actions. `base: './'` (works on subpath `/youtube-converter/`).
- Conversion on-device with ffmpeg.wasm **single-thread** (`@ffmpeg/ffmpeg@0.12.15`, `@ffmpeg/core@0.12.10`, use `dist/esm/ffmpeg-core.js` + `.wasm`), served from our own origin (copied to `public/ffmpeg/` by `scripts/copy-ffmpeg-core.mjs`, gitignored). No COOP/COEP, no CDN, no Google Fonts (self-host `@fontsource/ibm-plex-sans-thai@5.3.1`).
- Every source becomes a Blob: uploaded file | direct media URL with CORS | platform URL (YouTube/TikTok/…) via a **user-configured cobalt backend** (Settings; empty by default). With no backend, platform URLs show a friendly card: "set up a server" / "upload the file instead".
- UI: Thai primary, English toggle. Light/dark. Privacy badge: processed on device. Footer disclaimer: own/permitted content only; downloading from YouTube may violate platform ToS.
- Product name: **ToneCut** (do not use "YouTube" in the brand).

## Files & ownership (no file has two owners)
```
index.html  package.json  vite.config.js  .gitignore  LICENSE  README.md  .github/workflows/deploy.yml
scripts/copy-ffmpeg-core.mjs  make-fixtures.mjs  serve-subpath.mjs
public/favicon.svg
src/main.js state.js i18n.js selftest.js  locales/th.js en.js  styles/tokens.css base.css components.css
src/lib/formats.js args.js ffmpeg.js audio-decode.js source.js backend-cobalt.js download.js
src/ui/header.js source-panel.js(+.css) trim-panel.js(+.css) format-panel.js(+.css) export-panel.js(+.css) settings-dialog.js(+.css) toast.js
tests/*.test.mjs (node:test, no deps)
```
vite.config.js: `export default { base:'./', optimizeDeps:{exclude:['@ffmpeg/ffmpeg']}, worker:{format:'es'}, build:{target:'es2022'} }`

## Design spec
Calm single column (max-width 760px, centered; padding 16 mobile / 24 desktop). Inspired by cobalt.tools (one focused input, minimal chrome) and mp3cut.net (trim range, fades, one-click iPhone ringtone). Soft violet on neutral surfaces, generous whitespace, one primary action per step.

Tokens (`[data-theme=dark]` + `prefers-color-scheme`), light / dark:
bg #F6F6FB/#0E0F14, surface #FFFFFF/#171922, surface-2 #EFF0F7/#1F2230, border #E2E4EE/#2B2F3F, text #14151A/#ECEDF3, text-muted #5B6070/#A2A7B8, primary #5B3DF5/#8B73FF (text on primary: white / #0E0F14), primary-soft #ECE8FF/#2A2450, accent #FF4D7E/#FF6B93 (waveform selection, playhead), wave-idle #C9CBE0/#3A3F52, success #0F8A47/#3DD68C, warning #B25E00/#FFB547, danger #C8281C/#FF6B5E, focus rgba(91,61,245,.45)/rgba(139,115,255,.55). All pairs ≥ WCAG AA.
Type: `"IBM Plex Sans Thai","Noto Sans Thai",system-ui,sans-serif`; import `@fontsource/ibm-plex-sans-thai/{400,500,600}.css` in main.js. Base 16px, line-height 1.65, scale 14/16/18/22/30/40 (hero clamp(28px,5vw,40px)); tabular-nums for times/sizes.
Spacing 4px scale; radii card 20 / input+button 12 / chip 999; light shadow `0 1px 2px rgb(20 21 26/.04),0 8px 24px rgb(20 21 26/.06)`; motion 150–200ms ease-out, none under prefers-reduced-motion.

Layout top→bottom: sticky header 56px (wordmark+logo; TH/EN segmented toggle; theme cycle auto/light/dark; settings gear) → hero (H1 "แปลงวิดีโอเป็นไฟล์เสียง & ริงโทน", one-line subtitle, privacy badge with lock icon) → stepper (1 Source → 2 Trim → 3 Format → 4 Download; `aria-current="step"`; ≤480px show numbers + current label) → **Step1 Source card** (URL input + Paste + go button; "หรือ/or" divider; dropzone dashed 2px, 160px, accepts `video/*,audio/*`; supported-sources hint; after load collapses to summary row name·size·duration·"เปลี่ยน") → **Step2 Trim card** (canvas waveform 128px desktop/96 mobile, idle bars `--wave-idle`, selection `--accent`, dim outside, two 44px-wide handles, playhead; play/pause; numeric Start/End `m:ss.s`; Duration read-out warning colour over preset limit; fade in/out sliders 0–5s step 0.5; reset link) → **Step3 Format card** (preset chips iPhone ringtone / Android ringtone / Notification / Full file with SVG icons, `aria-pressed`; format radio grid MP3 M4A M4R WAV OGG FLAC Opus 4 cols mobile / 7 desktop; quality select hidden for lossless → "Lossless" badge; normalize switch; filename input with fixed ext suffix) → **Step4 Export card** (big primary Convert; progress bar+phase+Cancel; done: `<audio controls>` preview, filename/size/format, Download primary, "convert to other format" + "start over"; collapsible "how to set as ringtone" iPhone: GarageBand or Finder/iTunes; Android: Settings→Sound→Ringtone) → footer (disclaimer, GitHub source link, privacy anchor, version).

States: Empty (steps 2–4 dimmed, `aria-disabled`, hint "upload or paste a link first"); Fetching (progress bytes/% + Cancel); Decoding (skeleton shimmer); Engine loading first time (phase text, ~31 MB, byte progress; quietly prefetch engine after source loaded); Converting (phase + %, only Cancel enabled); Done; Error inline `role="alert"` with an action (cors→upload instead; no backend→configure/upload; backend-auth→check API key; decode→try other file; engine→retry; >500MB warn, >1.5GB block).
Responsive: mobile-first breakpoints 480/768/1024; at 375px no horizontal scroll, touch targets ≥44px; at 1280 Start/End/Duration in one row.
A11y: `<html lang>` follows toggle; skip link; landmarks; trim handles `role="slider"` with aria-valuemin/max/now/valuetext, arrows ±0.1s, Shift ±1s, Home/End, Space play/pause; progress `role="progressbar"`; `aria-live="polite"` `#toast-region`; Settings is `<dialog>` (Esc closes, focus returns to gear); focus ring `outline:3px solid var(--focus);outline-offset:2px`; never colour alone.

## Contracts
Times in seconds (float), sizes in bytes. Named exports only.

### state.js
```js
export function createStore(initial) // {get(), set(patch) shallow merge, update(fn), subscribe(fn(s,prev)) => unsubscribe}
export const initialState = {
  lang:'th', theme:'system', step:'source',            // step: 'source'|'trim'|'format'|'export'
  status:'idle',   // 'idle'|'fetching'|'decoding'|'ready'|'loading-engine'|'converting'|'done'|'error'
  source:null,     // {blob,name,size,mime,ext,origin:'upload'|'direct'|'backend',url?}
  media:null,      // {duration,sampleRate,channels,peaks:Float32Array,audioBuffer}
  trim:{start:0,end:0,fadeIn:0,fadeOut:0},
  output:{presetId:'full',format:'mp3',bitrate:192,sampleRate:44100,normalize:false,filename:''},
  progress:null,   // {phase:'download'|'engine'|'decode'|'encode',ratio:0..1|null,loaded?,total?}
  result:null,     // {blob,url,filename,size,mime,format}
  error:null,      // {code:ErrorCode,where:'source'|'trim'|'format'|'export',detail?}
};
// ErrorCode: cors http not-media unsupported-url no-backend backend backend-auth picker decode engine memory too-large aborted generic
```
Nested objects (`trim`,`output`) are replaced whole.

### actions (built in main.js, passed to every panel)
```js
{ loadFile(file):Promise, loadUrl(input):Promise, setTrim(patch) /*clamps 0<=start<end<=duration, fades<=(end-start)/2*/,
  applyPreset(id) /*sets output; trims end to preset.defaultDuration if longer*/, setOutput(patch) /*manual format/bitrate change => presetId 'custom' unless matching*/,
  convert():Promise, cancel(), reset() /*revoke result.url; back to initialState keeping lang/theme*/, goToStep(step), openSettings() }
```
UI modules: `export function mount(root, {store, actions, t}) -> {destroy()}`. Panels re-render from `store.subscribe`; never mutate the store directly; call actions. Mount points in index.html: `#app-header #panel-source #panel-trim #panel-format #panel-export #settings-dialog(<dialog>) #toast-region #stepper footer#app-footer`.
`toast.js`: `export function showToast(msg,{kind:'info'|'success'|'error',timeout=4000})`.

### lib/formats.js
`FORMATS: Record<id,{id,labelKey,ext,mime,muxer,codec,lossless,bitrates,defaultBitrate,sampleRate}>`
| id | ext | mime | muxer | codec | bitrates (default) | sr |
|---|---|---|---|---|---|---|
| mp3 | .mp3 | audio/mpeg | mp3 | libmp3lame | 128,192,256,320 (192) | 44100 |
| m4a | .m4a | audio/mp4 | ipod | aac | 128,192,256 (192) | 44100 |
| m4r | .m4r | audio/mp4 | ipod | aac | 128,192,256 (256) | 44100 |
| wav | .wav | audio/wav | wav | pcm_s16le | lossless (null) | 44100 |
| flac | .flac | audio/flac | flac | flac | lossless (null) | 44100 |
| ogg | .ogg | audio/ogg | ogg | libvorbis | 128,192,256,320 → `-q:a` 4/6/8/9 (192) | 44100 |
| opus | .opus | audio/ogg; codecs=opus | ogg | libopus | 64,96,128,160 (128) | 48000 required |

`PRESETS = [{id:'iphone',format:'m4r',bitrate:256,defaultDuration:30,maxDuration:40,fadeIn:0,fadeOut:1},{id:'android',format:'mp3',bitrate:192,defaultDuration:30,maxDuration:40,fadeIn:0,fadeOut:1},{id:'notify',format:'ogg',bitrate:128,defaultDuration:3,maxDuration:10,fadeIn:0,fadeOut:0.3},{id:'full',format:'mp3',bitrate:192,defaultDuration:null,maxDuration:null,fadeIn:0,fadeOut:0}]`
`getPreset(id)`; `checkDuration(presetId,seconds) -> {ok,level:'ok'|'warn'|'block',messageKey?}` (iphone >30 warn 'trim.overLimitSoft', >40 block 'trim.overLimitHard'; android >40 warn).
If the ffmpeg core lacks `libvorbis`, T4 falls back to native `vorbis` with `-strict -2` (report it).

### lib/args.js (pure, no DOM)
`buildFfmpegArgs({inputName,outputName,format,bitrate,sampleRate,start,end,fadeIn,fadeOut,normalize,title}) -> string[]` in this order:
`-ss {start} -i {inputName} -t {end-start} -vn -map 0:a:0 -af {filters} -c:a {codec} [bitrate opts] -ar {sr} -ac 2 -map_metadata -1 [-metadata title=..] [-movflags +faststart for ipod] -f {muxer} {outputName}`
filters joined by commas: normalize → `loudnorm=I=-14:TP=-1:LRA=11,aresample={sr}`; fadeIn>0 → `afade=t=in:st=0:d={fadeIn}`; fadeOut>0 → `afade=t=out:st={dur-fadeOut}:d={fadeOut}`. Omit `-af` if no filters. Numbers with 3 decimals. Lossless: no bitrate flags. Vorbis `-q:a N`; others `-b:a {k}k`.
`inputNameFor(mime, originalName) -> 'input.<ext>'` (default `input.bin`).

### lib/ffmpeg.js
```js
isEngineLoaded(); loadEngine({onProgress?(loaded,total),signal?}) // idempotent; fetch new URL('ffmpeg/ffmpeg-core.wasm',document.baseURI) with streamed progress -> blob URL; coreURL=new URL('ffmpeg/ffmpeg-core.js',document.baseURI).href; new FFmpeg().load({coreURL,wasmURL})
transcode({data:Uint8Array,inputName,args,outputName,onProgress?(ratio),signal?}) -> Uint8Array // writeFile→exec→readFile→deleteFile; throws EngineError{code:'aborted'|'engine'|'memory'}
extractWav(data,inputName) -> Uint8Array // mono 22050Hz pcm_s16le, decode fallback
terminate(); onLog(fn)->unsubscribe
```
### lib/audio-decode.js
`decodeToBuffer(blob,{fallback?(u8)=>Promise<Uint8Array>}) -> AudioBuffer` (try decodeAudioData, on failure extractWav fallback); `computePeaks(buf,buckets)->Float32Array` (max |sample| of mono mix, 0..1); `makeWavBlob(samples:Float32Array,sampleRate)->Blob`.
### lib/source.js
`PLATFORM_PATTERNS` (youtube incl. youtu.be/music.youtube.com, tiktok, facebook/fb.watch, instagram, x/twitter, soundcloud, vimeo, bilibili, reddit…); `classifyInput(str)->{kind:'platform'|'direct'|'invalid',service?,url?:URL}` (direct = http(s) not matching platform); `fetchMedia(url,{onProgress?,signal?})->Blob` throws `SourceError{code:'cors'}` on TypeError, `{code:'http',status}`, `{code:'not-media'}` for text/html content-type; `class SourceError extends Error {code,status?}`.
### lib/backend-cobalt.js (localStorage key `ytc.backend`)
`getBackendConfig()->{url,apiKey}` (defaults ''); `setBackendConfig(cfg)`; `hasBackend()`; `checkBackend(cfg)->{ok,version?,services?,error?}` (GET {url}); `resolveMedia(sourceUrl,cfg,{signal})->{downloadUrl,filename}`: `POST {url}` headers `Accept/Content-Type: application/json` + `Authorization: Api-Key {key}` if key; body `{url,downloadMode:'audio',audioFormat:'best',alwaysProxy:true,filenameStyle:'basic'}`. Response: `tunnel`|`redirect`→{downloadUrl:url,filename}; `picker`→use `audio` if present else BackendError('picker'); `local-processing`→`tunnel[0]` when type==='audio' else BackendError('backend'); `error` with code matching `/^error\.api\.auth/`→'backend-auth' else 'backend' (detail=error.code). Caller must fetch the tunnel immediately (expires ~90s).
### lib/download.js
`sanitizeFilename(base)` keep Thai/Latin/digits/space/-_.(), strip `[\\/:*?"<>|]` + control chars, collapse spaces, trim, max 80, fallback 'audio' (e.g. `ริงโทน เพลง:1?` → `ริงโทน เพลง1`); `withExt(base,ext)`; `saveBlob(blob,filename)` (a[download], revoke after 1s); `formatBytes(n,lang)`; `formatTime(sec)` 'm:ss.s'; `parseTime(str)->number|null`.
### i18n.js
`initI18n(lang?)` (localStorage `ytc.lang` → navigator.language startsWith 'th' ? 'th':'en'); `t(key,vars?)` ('{name}' interpolation; missing → key + console.warn); `setLang(lang)` (sets html lang, persists, dispatches window `langchange`); `getLang()`; `applyTranslations(root)` ([data-i18n] → textContent; [data-i18n-attr="placeholder:key;aria-label:key2"]).
Locale files: one flat object each, identical keys. Required keys (panels may use only these):
```
app.title app.tagline app.privacy skip.link nav.settings nav.lang nav.theme
steps.source steps.trim steps.format steps.export steps.locked
source.urlPlaceholder source.paste source.go source.or source.dropTitle source.dropHint source.browse source.supported source.fetching source.decoding source.change
source.noBackend.title source.noBackend.body source.noBackend.configure source.noBackend.upload
trim.start trim.end trim.duration trim.play trim.pause trim.fadeIn trim.fadeOut trim.reset trim.handleStart trim.handleEnd trim.overLimitSoft trim.overLimitHard
format.presets preset.iphone preset.iphone.hint preset.android preset.android.hint preset.notify preset.notify.hint preset.full preset.full.hint
format.type format.quality format.lossless format.normalize format.normalizeHint format.filename format.mp3 format.m4a format.m4r format.wav format.flac format.ogg format.opus
export.convert export.engine export.engineSize export.encoding export.cancel export.done export.download export.again export.startOver export.size export.help.title export.help.iphone export.help.android
settings.title settings.intro settings.backendUrl settings.backendHint settings.apiKey settings.apiKeyHint settings.test settings.testOk settings.testFail settings.save settings.clear settings.close
errors.cors errors.http errors.notMedia errors.unsupportedUrl errors.noBackend errors.backend errors.backendAuth errors.picker errors.decode errors.engine errors.memory errors.tooLarge errors.aborted errors.generic
disclaimer.short footer.source footer.privacy footer.privacyBody
```
(i18n parity test must also verify these exist.)
### CSS contract (T1 owns globals)
Global classes: `.card .card__title .btn .btn--primary .btn--secondary .btn--ghost .btn--icon .chip .segmented .radio-grid .field .label .input .select .switch .range .progress(.progress__bar) .dropzone(.is-dragover) .alert--info|warn|error|success .badge .stepper .visually-hidden .skeleton`; state attrs `[aria-disabled=true] [aria-pressed=true] [hidden]`. Panels may only add classes prefixed with their own name (`.trim-*` etc.) in their own css file.
### selftest.js
`?selftest=1` → main.js does `import('./selftest.js').then(m=>m.run(document.querySelector('main')))`. Generates 5s 440Hz stereo WAV; for each of the 7 formats transcodes 1.0–3.5s with fadeOut 0.5; checks magic bytes (mp3 `ID3` or 0xFF+(b&0xE0)==0xE0; m4a/m4r `ftyp` at offset 4; wav RIFF…WAVE; ogg `OggS`+`vorbis` in first 64B; opus `OggS`+`OpusHead` at offset 28; flac `fLaC`); decodes outputs where possible and checks duration 2.5±0.1; takes the M4A output back as input → MP3 and rechecks; renders PASS/FAIL table; sets `window.__selftest={passed,results}`; logs `SELFTEST PASS|FAIL`.

## Tasks
| ID | Files | Model |
|---|---|---|
| T0 | package.json (deps pinned exactly, scripts: predev/prebuild copy core, dev, build, preview, test=`node --test tests/`, serve:subpath, fixtures), vite.config.js, .gitignore (node_modules, dist, public/ffmpeg, tests/fixtures/*.wav|mp4, .claude/settings.local.json), LICENSE(MIT), public/favicon.svg, scripts/copy-ffmpeg-core.mjs, src/state.js; run `npm install` | haiku |
| T1 | index.html, src/styles/* | sonnet |
| T2 | i18n.js, locales/th.js en.js, tests/i18n.test.mjs | sonnet |
| T3 | lib/formats.js args.js download.js + tests | sonnet |
| T4 | lib/ffmpeg.js audio-decode.js selftest.js | sonnet |
| T5 | lib/source.js backend-cobalt.js tests/source.test.mjs | sonnet |
| T6 | ui/trim-panel.js/.css (hi-DPI canvas via devicePixelRatio+ResizeObserver, pointer-event handles, keyboard sliders, preview with AudioBufferSourceNode + gain ramps mimicking fades, rAF playhead) | sonnet |
| T7a | ui/source-panel, settings-dialog, header | sonnet |
| T7b | ui/format-panel, export-panel, toast | sonnet |
| T8 | main.js + final edits to locales | sonnet |
| T9 | .github/workflows/deploy.yml, scripts/make-fixtures.mjs, serve-subpath.mjs, README.md (Thai first then English) | haiku |

Order: T0 → (T1–T7b, T9 parallel) → T8 → independent review.

## Success criteria (reviewer verifies by running)
1. `npm ci && npm test` exit 0 (args exact arrays for mp3 / m4r+fades / opus 48k / wav no -b:a / normalize order; formats; download; source classifier for youtu.be, m.youtube.com, tiktok, direct .mp3, ftp: invalid; cobalt response mapping; i18n parity).
2. `npm run build` ok; `dist/ffmpeg/ffmpeg-core.wasm` = 32,232,419 bytes; no absolute `src="/`/`href="/` in dist/index.html; initial JS (excl. ffmpeg core) < 150 KB gzip.
3. `node scripts/serve-subpath.mjs` serves dist at `http://localhost:4174/youtube-converter/`; zero console errors/warnings; no requests to other hosts.
4. `?selftest=1` → `window.__selftest.passed === true` in Chromium for all 7 formats + M4A round trip.
5. E2E: `npm run fixtures` → tone-10s.wav (+ .mp4 if system ffmpeg); upload via file input → waveform, duration 0:10.0; iPhone preset → M4R, selection clamped to 10s; convert → download `.m4r` with `ftyp` at bytes 4–8; MP3 320 header valid; Cancel mid-convert leaves usable state.
6. YouTube URL with no backend → no-backend card with both CTAs (no uncaught error); direct URL without CORS → errors.cors + upload action; Settings Test against unreachable URL → settings.testFail.
7. At 375×812 and 1280×800, light+dark: `scrollWidth <= innerWidth`, screenshots clean.
8. Keyboard-only flow works; TH/EN toggle changes every visible string and `<html lang>`; Lighthouse a11y ≥95 if available.
9. No network request carries file bytes during upload+convert.

## Deploy (prepare locally; publish ONLY after user confirms)
Public repo `youtube-converter`; Pages via Actions. deploy.yml: on push main + workflow_dispatch; permissions contents:read, pages:write, id-token:write; concurrency group pages; job build (ubuntu-latest: checkout@v4, setup-node@v4 node 22 cache npm, `npm ci`, `npm test`, `npm run build`, configure-pages@v5, upload-pages-artifact@v3 path dist); job deploy needs build, environment github-pages, deploy-pages@v4.
README: title, features, how it works (on-device ffmpeg.wasm; first load ~31 MB then cached), privacy, platform links & cobalt backend (self-host with Docker; `CORS_WILDCARD=1` default or `CORS_WILDCARD=0`+`CORS_URL=https://<owner>.github.io`; optional API key; public cobalt instance won't work from a static site), ringtone how-to, local dev (`npm i`, `npm run dev`, `npm test`, `?selftest=1`), deployment, legal disclaimer, MIT + credits (ffmpeg.wasm, cobalt, IBM Plex Sans Thai).

## Risks
- Core may lack an encoder → selftest reveals; fall back/drop and report.
- Vite 8 + ffmpeg module worker build failure → pin `vite@^6`.
- Cobalt tunnel CORS unverified → error handling covers.
- Mobile Safari memory → warn >500MB, block >1.5GB, `memory` error text.

## Addendum: local helper
Full frozen spec: `docs/HELPER-SPEC.md` (read it before touching the helper, `src/lib/helper.js`, or the source card).
- Adds a zero-dependency Node helper that wraps the user's own yt-dlp and speaks the cobalt subset the client uses, listening on `127.0.0.1:9876`.
- New ErrorCodes: `helper-ytdlp` (yt-dlp missing on the helper side) and `helper-blocked` (browser denied local network / loopback access). Both must be added to `ERROR_CODES` in `src/state.js`, the `ERROR_KEYS` in `src/ui/export-panel.js`, and the i18n locales with parity.
- New files: `helper/tonecut-helper.mjs`, `src/lib/helper.js`, `tests/helper.test.mjs`, `tests/helper-client.test.mjs`, `tests/fixtures/fake-yt-dlp.mjs`.
- Modified existing files: `src/lib/backend-cobalt.js`, `src/lib/source.js` (loopback init spread only), `src/main.js`, `src/ui/source-panel.js/.css`, `src/ui/settings-dialog.js/.css`, `tests/i18n.test.mjs`, `README.md`.
