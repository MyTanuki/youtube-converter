# ToneCut local helper — frozen spec

Problem: a static GitHub Pages site cannot fetch YouTube media; public cobalt (api.cobalt.tools) needs a Turnstile JWT (`error.api.auth.jwt.missing`). Fix: a zero-dependency single-file Node helper the user runs locally; it wraps the user's own `yt-dlp` and speaks the cobalt subset our client already uses (`src/lib/backend-cobalt.js` — read it). The web app auto-detects it at `http://127.0.0.1:9876/`. Works in Chrome/Edge/Firefox (https page → http loopback). Safari blocks it (tell Safari users to switch browser). Do not change `resolveMedia`/`fetchMedia` contracts.

## Facts (verified 2026-12-16)
- YouTube extraction needs an external JS runtime (yt-dlp ≥2025.11.12). Deno is default; Node ≥22 is enabled with `--js-runtimes node:<path>`. winget exe / `pip install "yt-dlp[default]"` include yt-dlp-ejs. Helper passes `--js-runtimes node:${process.execPath}` when Node major ≥22.
- Windows install: `winget install -e --id OpenJS.NodeJS.LTS`, `winget install -e --id yt-dlp.yt-dlp` (or `py -m pip install -U "yt-dlp[default]"`).
- Chrome Local Network Access: prompt since Chrome 142; later a separate `loopback-network` permission (planned ~145, unconfirmed). Use `fetch(url,{targetAddressSpace:'loopback'})` for loopback URLs (harmless where unsupported). Query `navigator.permissions.query({name:'loopback-network'})` first, fall back to `'local-network'`, catch errors, NEVER query `'local-network-access'` (can crash old renderers). Only trigger the connection from a user click while state is 'prompt'. Old PNA header `Access-Control-Allow-Private-Network: true` is deprecated: send it only in reply to a preflight that requests it.

## Helper: `helper/tonecut-helper.mjs` (Node ≥22, no deps)
Options: `--port` (default 9876, `0` = free port), `--yt-dlp <path>` (a .mjs/.js path is run with process.execPath), `--allow-origin <o>` (repeatable). Env: `TONECUT_PORT`, `TONECUT_YTDLP`, `TONECUT_ORIGINS`, `TONECUT_TTL_MS`. Listens on **127.0.0.1 only**; prints one JSON line `{"listening":port}` then a human disclaimer; runs `yt-dlp --version` to detect. Exports `buildYtDlpArgs`, `isAllowedOrigin`, `validateSourceUrl`; runs `main()` only when it is the entry point.

Endpoints
- `GET /` → `{cobalt:{version:"tonecut-helper-1",url,services:[...]},tonecut:{helper:1,ytdlp:"2026.x"|null,jsRuntime:"node 24.x"|"deno(default)"|null}}`.
- `OPTIONS *` → 204 + CORS for allowed origin else 403.
- `POST /` requires `Content-Type: application/json`, body ≤ 8 KB (else 413), `downloadMode==='audio'`. Success `{status:"tunnel",url:"http://127.0.0.1:<port>/tunnel/<32hex>",filename:"<sanitized title ≤80>.<ext>"}`; failure `{status:"error",error:{code,context?:{detail}}}`. Request stays open until yt-dlp finishes; if the client disconnects (`req 'close'`) kill the job.
- `GET /tunnel/:id` id must match `^[a-f0-9]{32}$`, looked up in a Map (never build a path from it); stream file with Content-Type by extension (m4a→audio/mp4, webm→audio/webm, opus/ogg→audio/ogg, mp3→audio/mpeg, else application/octet-stream) + Content-Length; valid for TTL (default 5 min) then job dir deleted.

Error codes (HTTP): `error.helper.origin` 403, `.host` 403, `.url.invalid` 400, `.mode` 400, `.busy` 429, `.ytdlp.missing` 503, `.too_large` 413, `.timeout` 504, `.download` 502 (detail = last `ERROR:` line ≤200 chars).

Security
1. `Host` header must be exactly `127.0.0.1:<port>` or `localhost:<port>` (anti DNS-rebinding).
2. Allowed origins: `https://mytanuki.github.io`, `http://localhost:5173`, `http://127.0.0.1:5173`, `http://localhost:4173`, `http://localhost:4174` + `--allow-origin`. Allowed → `ACAO:<origin>`, `Vary: Origin`, Allow-Methods `GET,POST,OPTIONS`, Allow-Headers `Content-Type,Accept,Authorization`, Expose-Headers `Content-Length`, Max-Age 600. POST/tunnel with no or disallowed Origin → 403 without CORS headers. Only `GET /` is allowed without Origin (curl health check).
3. URL: `new URL()`, protocol http/https, no username/password, host in a copy of `PLATFORM_PATTERNS` hosts (src/lib/source.js) with exact-or-subdomain rule (blocks intranet fetching).
4. `spawn(bin,args,{shell:false,windowsHide:true})`, URL last argv after `--`. Kill on timeout/cancel (Windows: `execFile('taskkill',['/pid',pid,'/T','/F'])`).
5. One job at a time, 10-minute timeout, per-job `fs.mkdtemp(os.tmpdir()/tonecut-)`, delete the temp root on SIGINT/SIGTERM/exit. No `--cookies-from-browser`, `--ignore-config`.

yt-dlp argv:
```
--ignore-config --no-playlist --playlist-items 1 --no-progress --no-mtime --no-part
-f "bestaudio[ext=m4a]/bestaudio/best" --max-filesize 500M --socket-timeout 30
-o <jobDir>/media.%(ext)s --print-to-file "after_move:%(title)j" <jobDir>/title.json
[--js-runtimes node:<process.execPath> if Node major >=22] -- <url>
```
No `-x` (no ffmpeg needed; ffmpeg.wasm decodes m4a/webm). The test URL has `list=RD…` — `--no-playlist -I 1` must yield only that video. Media file = the single entry matching `^media\.[a-z0-9]{1,5}$`. Exit 0 but no media → `too_large` if output mentions `max-filesize`, else `download`. Implementer: confirm `--print-to-file` doesn't force quiet mode via `yt-dlp --help` knowledge/docs (if unsure use `--print-to-file` anyway but also tolerate missing title.json → title "audio").

## Client
New `src/lib/helper.js` exports: `HELPER_URL='http://127.0.0.1:9876/'`; `loopbackInit(url)` → `{targetAddressSpace:'loopback'}` for 127.0.0.1/localhost/[::1] else `{}`; `getLoopbackPermission()` → `'granted'|'prompt'|'denied'|'unsupported'`; `detectHelper({timeoutMs=1500})` → `{ok,cfg?,ytdlp,jsRuntime}` (requires `tonecut.helper>=1`; positive result cached for session); `invalidateHelper()`; `mapHelperError(detail)` → ErrorCode|null (`error.helper.ytdlp.missing`→`helper-ytdlp`, `error.helper.too_large`→`too-large`, else null).
`backend-cobalt.js` and `source.js`: spread `...loopbackInit(url)` into their fetch options; nothing else.
`main.js` `loadUrl`, platform link + no backend configured: status fetching; permission 'granted'/'unsupported' → silent probe; helper answers → `resolveMedia(url,cfg)` → `fetchMedia`; no answer → `no-backend`. 'prompt' → return `no-backend` WITHOUT probing (pasting never triggers the browser prompt). 'denied' → `helper-blocked`. New action `connectHelper(input)` (from the card's button click): probe with 60 s timeout (time to answer the browser prompt), then `loadUrl(input)`. A `BackendError` whose detail maps via `mapHelperError` becomes that code; a network failure calls `invalidateHelper()`.
New ErrorCodes `helper-ytdlp`, `helper-blocked` (add to ERROR_CODES, state.js comment, `export-panel.js` ERROR_KEYS).
`source-panel.js/.css` no-backend card: `<details>` setup guide with copyable code blocks + Copy button; Step 1 install: `winget install -e --id OpenJS.NodeJS.LTS; winget install -e --id yt-dlp.yt-dlp`; Step 2: `iwr https://raw.githubusercontent.com/MyTanuki/youtube-converter/main/helper/tonecut-helper.mjs -OutFile tonecut-helper.mjs; node tonecut-helper.mjs`; primary "Connect helper" button (→ `actions.connectHelper`) + existing Configure server / Upload buttons; `helper-blocked` gets an Upload action; browserNote (Safari unsupported).
`settings-dialog.js`: hint + "Use local helper" button filling `HELPER_URL`.
i18n keys (th+en, add to REQUIRED in tests/i18n.test.mjs): `source.helper.title body step1 step2 step3 connect copy copied working browserNote legal`, `errors.helperYtdlp`, `errors.helperBlocked`, `settings.helperHint`, `settings.useHelper`.
Legal text (`source.helper.legal`, README helper section, helper startup message): "Use only with content you own or have permission to download. Downloading from YouTube may violate YouTube's Terms of Service." "The helper runs yt-dlp on your own computer; ToneCut never sees your links." yt-dlp is the user's own install, not redistributed; no cookies, no DRM.

## Tests (node:test, no network, no real yt-dlp)
`tests/fixtures/fake-yt-dlp.mjs`: `--version` → `2026.12.01`; otherwise writes `media.m4a` (default: JSON of received argv; if env `FAKE_MEDIA` points to a file, copy that real file instead) and `title.json`; `FAKE_MODE=fail|toolarge|slow|empty`.
`tests/helper.test.mjs` (spawn helper with `--port 0 --yt-dlp <stub>`): 1 GET / shape+ACAO; 2 preflight allowed→204, evil→403 no ACAO; 3 POST with evil/no Origin or `Host: evil.test`→403; 4 `file:`, `https://example.com`, `-o`, missing url → url.invalid and stub never runs; 5 the `list=RD` URL → tunnel; stub argv has `--no-playlist`,`-I`/`--playlist-items`,`1`,`--ignore-config`, `--` second-to-last and the URL last; Content-Type audio/mp4; 6 malformed/traversal tunnel ids → 404; 7 two concurrent POSTs → second 429; 8 fail→download, toolarge→too_large; 9 missing binary → `ytdlp:null` + ytdlp.missing; 10 TTL 200 ms → tunnel 404 and dir gone; 11 body > 8 KB → 413.
`tests/helper-client.test.mjs`: mock `fetch` + `navigator.permissions`: permission states, probe timeout, caching, `mapHelperError`, `loopbackInit`.

## Ownership (no overlaps)
A: `helper/tonecut-helper.mjs`, `tests/helper.test.mjs`, `tests/fixtures/fake-yt-dlp.mjs` (sonnet). B: `src/lib/helper.js`, `src/lib/backend-cobalt.js`, `src/lib/source.js`, `tests/helper-client.test.mjs` (sonnet). C: `src/main.js`, `src/state.js`, `src/ui/source-panel.js/.css`, `src/ui/export-panel.js`, `src/ui/settings-dialog.js/.css`, `src/locales/th.js en.js`, `tests/i18n.test.mjs` (sonnet). D: `README.md`, `docs/PLAN.md` (haiku). C codes against B's frozen exports.

## Success criteria
1 `npm test` exit 0 offline. 2 `npm run build` ok. 3 No helper running → pasting the test URL shows the setup card, no uncaught errors. 4 Helper + stub (`--allow-origin http://localhost:4174`, FAKE_MEDIA=a real small m4a/wav-compatible file) → Connect leads to the trim step. 5 `curl -H "Origin: https://evil.test" -X POST` → 403. 6 Manual (user, Windows, Chrome/Edge, real yt-dlp, live site): paste `https://www.youtube.com/watch?v=l6zCSCrnIDE&list=RDl6zCSCrnIDE&start_radio=1`, click Connect, allow the browser prompt; one song loads; iPhone M4R export works; stopping the helper empties `%TEMP%\tonecut-*`.
