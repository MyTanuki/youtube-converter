# ToneCut phase 2: Android app + mobile-first icon UI (plan)

Status: PLAN, waiting for the user's decisions in section 7. Planner: opus, 2026-12-16. Phase 1 contracts in `docs/PLAN.md` and `docs/HELPER-SPEC.md` still apply unless this file changes them explicitly.

User request (TH): "ทำเป็นไฟล์ติดตั้งบน Android โดยให้ออกแบบหน้าตาใหม่ให้เหมาะสมกับ mobile โดยลดเมนู เปลี่ยนเป็นการใช้ icon และสัญลักษณ์แทนเพื่อให้ใช้งานได้ง่าย"
Goal: an installable Android APK of ToneCut, plus a new mobile UI with fewer menus that uses icons and symbols, is easy to use, and stays clean and modern. The product goal is unchanged: video from YouTube and other sources, or a local file, turned into an audio clip or ringtone in several formats.

---

## 1. Facts

### 1.1 This Windows machine (checked read-only on 2026-12-16)
| Tool | Result |
|---|---|
| Node | **v24.16.0** (`C:\Program Files\nodejs`). npm is present. This meets Capacitor 9's Node ≥24 requirement. |
| java / javac / keytool | **missing**. `JAVA_HOME` is not set. |
| Android SDK | **missing**. `ANDROID_HOME` and `ANDROID_SDK_ROOT` are not set. `%LOCALAPPDATA%\Android\Sdk` and the Android Studio folder do not exist. |
| sdkmanager / adb / emulator / gradle | **missing** |
| Connected Android device | none (there is no adb to ask) |
| yt-dlp / ffmpeg (system) | missing (not needed for the APK) |

**What this means:** nothing Android can be built, installed or run on this machine. Android builds run **only in GitHub Actions** (ubuntu runner). Installing JDK 21 and Android Studio locally is optional, and the user decides it (D5). Everything outside the APK can be checked here: web UI, unit tests, mobile-viewport browser checks, and a mock Android adapter.

### 1.2 External state (researched 2026-12-16)
- **Capacitor:** npm `@capacitor/android` dist-tag `latest` = **9.2.0** (`latest-8` = 8.7.1). The Capacitor 9 Android requirements are minSdk **26**, compileSdk/targetSdk **37** (Android 17), AGP **9.4.1**, Gradle wrapper **9.8.2**, Android Studio 2026.1.4+, and Node **≥24**. Release builds run R8 by default. Kotlin now comes built into AGP 9. Stale AGP flags in `gradle.properties` break the build. Apps that target API 37 and talk to local-network devices need `ACCESS_LOCAL_NETWORK` (not used by us). The System Bars plugin defaults `insetsHandling: 'native'`, so it no longer injects `--safe-area-inset-*`; we use CSS `env(safe-area-inset-*)`. The update guide does not state a JDK version. Capacitor 8 used JDK 21, so **assume JDK 21 (Temurin) and confirm it in task A1**. Sources: capacitorjs.com/docs/updating/9-0, registry.npmjs.org/@capacitor/android, capacitorjs.com/docs/v8/android/setting-target-sdk.
- **youtubedl-android (yausername)** is still maintained, but every release is marked pre-release. Latest is **0.18.1 "Add quickJS"** (16 Nov). 0.18.0 added **16 KB page-size support** and 0.17.1 moved to **Python 3.11.10**. It bundles Python and yt-dlp, and yt-dlp can update itself at runtime with `YoutubeDL.getInstance().updateYoutubeDL(ctx, UpdateChannel.STABLE)`. FFmpeg and aria2c are optional modules (Maven group `io.github.junkfood02.youtubedl-android`). The README recommends ABI splits (arm64-v8a, armeabi-v7a, x86, x86_64) but gives no size figures. Sources: github.com/yausername/youtubedl-android and its /releases page.
- **YouTube + yt-dlp:** since 2025.11.12, yt-dlp needs a JavaScript runtime plus `yt-dlp-ejs` for YouTube. Supported runtimes are deno ≥2.3, node ≥22 and **quickjs** (bun was deprecated on 2026-05-21). Seal users on 2026 yt-dlp builds still report "no supported JavaScript runtime". **Assumption to verify in spike S1:** youtubedl-android 0.18.1 bundles QuickJS and turns it on with `--js-runtimes quickjs`. If not, YouTube formats may be missing. Sources: github.com/yt-dlp/yt-dlp/issues/15012, pypi.org/project/yt-dlp-ejs, github.com/JunkFood02/Seal/issues/2543, gigazine 2026-05-25.
- **Trusted Web Activity / Bubblewrap:** a TWA just opens the live site in Chrome. Web Share Target works in a TWA (android-browser-helper ≥2.0.1, plus share-target metadata in the manifest). A TWA **cannot run yt-dlp**, so platform links still fail on the phone. Sources: developer.chrome.com/docs/android/trusted-web-activity/web-share-target, the @bubblewrap/cli README.
- **WebView + ffmpeg.wasm:** wasm32 can address at most 4 GB, but on mobile WebViews the practical limit is about 0.5 to 2 GB. ffmpeg.wasm keeps the input and the output in WASM memory at the same time. Never pass big files across the bridge as base64. Pass file paths or URLs instead. Sources: v8.dev/blog/4gb-wasm-memory, ffmpegwasm issue #623, capawesome.io/blog/capacitor-file-handling-guide.
- **Android developer verification (important for distribution):** **from 2026-09-30, app registration is required in Brazil, Indonesia, Singapore and Thailand.** It goes global in 2027. Unregistered apps can still be sideloaded with **adb** or the **"advanced flow"** (Google's power-user path with security checkpoints; reports mention a waiting period). A free **limited-distribution account** (students and hobbyists) can share an app to **up to 20 devices** with no ID and no fee. Developers who publish outside Play register in the **Android Developer Console**. Sources: android-developers.googleblog.com/2026/06/android-developer-verification.html, support.google.com/android-developer-console/answer/16561738, androidauthority.com (first-wave rollout).
- **CI (from established practice, not re-fetched):** `actions/setup-java@v4` (temurin 21), `android-actions/setup-android@v3`, `gradle/actions/setup-gradle@v4`, a keystore decoded from a base64 secret, `softprops/action-gh-release@v2`, and `reactivecircus/android-emulator-runner@v2` (KVM on ubuntu runners). All versions are pinned in task A5.

---

## 2. Architecture decision

### Options
| | (a) Capacitor WebView + local bundle + small Kotlin plugin | (b) TWA (Bubblewrap) | (c) Fully native (Kotlin/Compose + native ffmpeg) |
|---|---|---|---|
| Reuse of the phase-1 code | ~90% (store, actions, ffmpeg.wasm, waveform, i18n) | 100%, because it is the website | ~0%; everything is rewritten |
| Offline, no dependency on the site | yes (assets inside the APK) | no (needs github.io; Chrome must be installed) | yes |
| YouTube etc. on the phone | **yes**, through yt-dlp bundled natively | **no** (no native code) | yes |
| Share-sheet target ("Share to ToneCut") | yes (intent filter + plugin) | yes (Web Share Target) | yes |
| Save to MediaStore / set as ringtone | yes (plugin) | no (download only) | yes |
| Conversion speed and memory | wasm, single-thread (slower; memory limits apply) | same | fastest |
| Effort / risk | medium | low effort, but misses the core feature | high (a second app to maintain) |

**Recommendation: (a) Capacitor 9.** It is the only option that keeps one codebase and also makes YouTube links work on the phone. A TWA fails the main goal. Fully native doubles maintenance. A later option, not in this phase: switch transcoding to native ffmpeg through the youtubedl-android `ffmpeg` module if wasm turns out too slow or uses too much memory on real devices.

### How the pieces work on the device
- **Bundling:** `webDir: dist`, built in Vite `--mode app`. Capacitor serves it from `https://localhost` (`androidScheme: 'https'`). `document.baseURI` therefore resolves `ffmpeg/ffmpeg-core.wasm` locally with no change to `lib/ffmpeg.js`. Remove the helper files (`ToneCut-Helper.cmd`, `tonecut-helper.mjs`) from the app build.
- **Platform links:** the native plugin method `fetchMedia({url})` validates the URL against the same `PLATFORM_PATTERNS` host list and runs youtubedl-android in a coroutine with the **phase-1 helper argv**: `-f "bestaudio[ext=m4a]/bestaudio/best" --no-playlist -I 1 --max-filesize 500M`, no `-x`, plus `--js-runtimes quickjs` if S1 confirms it. Output goes to `cacheDir/dl/<id>/media.<ext>`. The method returns `{fileUrl: Capacitor.convertFileSrc(path), filename, size}`. Progress comes back as plugin events `{ratio, etaSec}`, and `cancel()` stops the process.
  The JS side then reads the file with the **existing** `fetchMedia(fileUrl)`, which streams with progress, so the rest of the pipeline (decode → trim → convert) is unchanged. Audio-only YouTube files are small (about 1 MB per minute), which also keeps WASM memory low.
- **Share-sheet target:** add `intent-filter`s on `MainActivity` for `ACTION_SEND` with `text/plain` (the YouTube app shares a URL as text), `audio/*` and `video/*`. The plugin copies a shared `content://` stream to `cacheDir/shared/…` and fires `shareReceived {kind:'url', text}` or `{kind:'file', fileUrl, name, mime, size}`. It covers cold start (`getPendingShare()`) and warm start (`onNewIntent`). The UI extracts the first URL from the text, because YouTube adds a title.
- **Picking a local file:** the existing `<input type=file accept="video/*,audio/*">` works in the Capacitor WebView (BridgeWebChromeClient handles the file chooser). No plugin is needed.
- **Saving the result:** `a[download]` on a blob **does nothing in the WebView**, so the app needs a native save. JS writes the result bytes into the plugin in **1 MB base64 chunks** (`beginWrite / appendChunk / endWrite → cachePath`). This is fine for outputs (a 3-minute 320k MP3 is about 7 MB) and avoids one huge bridge message. Then `saveToLibrary({cachePath, displayName, mime, collection:'music'|'ringtones'|'notifications'|'alarms'})` inserts into MediaStore: API 29+ uses `RELATIVE_PATH` (`Music/ToneCut`, `Ringtones`, `Notifications`, `Alarms`) and `IS_PENDING`; API 26–28 uses `WRITE_EXTERNAL_STORAGE maxSdkVersion=28` and asks for the permission at runtime. It returns `{contentUri}`. **Worth it, low risk.**
- **Share the result:** `shareFile({cachePath, mime})` uses a FileProvider and `Intent.createChooser`. **Worth it, low risk.**
- **Set as ringtone / notification / alarm:** `setAsSound({contentUri, type})`. The flow: if `Settings.System.canWrite()` is false, show an explainer sheet, then `ACTION_MANAGE_WRITE_SETTINGS` (`package:` URI), then check again on resume. After that, `RingtoneManager.setActualDefaultRingtoneUri`. **Worth it, medium risk:** some OEM skins (MIUI/HyperOS, some ColorOS) ignore it or override it, and some dual-SIM phones have a separate setting per SIM. There is always a fallback: "Open sound settings" (`Settings.ACTION_SOUND_SETTINGS`) plus a short how-to. Decision D4.
- **Back button:** `@capacitor/app` `backButton` → the UI router (see 3.8).

### Legal, policy and security
- **Legal / policy:** downloading from YouTube can break YouTube's Terms of Service. The app is **sideload only (GitHub Releases), never Google Play**, because Play rejects YouTube downloaders. Keep the phase-1 disclaimer on the home screen info sheet and in the README: own or permitted content only. The brand stays "ToneCut", with no YouTube logo or name in the icon or app name. Developer verification (1.2) affects how users in Thailand install the APK → decision D5.
- **WebView bridge exposure:** no `server.url` (the app never loads remote pages); `allowNavigation: []`; links outside the app open in the system browser. The plugin methods take only validated input: URLs must match the platform host allowlist; file paths must lie inside `cacheDir/{dl,shared,out}` (canonical-path check, no `..`); MIME must be `audio/*`; the display name is sanitized. `WebView.setWebContentsDebuggingEnabled` only in debug builds. `android:allowBackup="false"`, `usesCleartextTraffic=false`, and a network security config with no user CAs.
- **No remote code:** the JS and wasm ship inside the APK. **The one exception is the yt-dlp self-update**, which downloads Python code from github.com/yt-dlp at runtime. YouTube breaks old yt-dlp versions within weeks, so the app is close to useless without it → decision D3. If the user allows it: STABLE channel only, only when the user taps "Update engine", over HTTPS from the official release, with the version shown.

---

## 3. New mobile UI specification

### 3.1 Principles
One task per screen and one primary button per screen, in the thumb zone (bottom). Icons replace text menus, but each icon always has a localized label: a visible short label under large tiles, and `aria-label` + tooltip/long-press on icon-only buttons. Nothing that phase 1 does is lost: advanced options move into one bottom sheet. Same tokens, fonts, TH/EN, light/dark.

### 3.2 Shells and what is shared
- `document.documentElement.dataset.shell = 'app' | 'mobile' | 'desktop'`, set once at startup in `main.js`:
  - `'app'` when `window.Capacitor?.isNativePlatform()` is true (the native bridge injects it before page scripts run, so no import is needed to detect it).
  - `'mobile'` on the web when `matchMedia('(max-width: 640px)')` matches at load, or with `?shell=mobile` (dev/test override).
  - otherwise `'desktop'`: today's 4-card page, unchanged.
- **Both `app` and `mobile` use the new screen-based shell** (`src/shell-mobile/*`), so phones on the website benefit too (decision D6, recommended yes). Desktop keeps phase-1 panels. A resize across the breakpoint does not switch shells live; it applies on the next load, to avoid remounting in the middle of a job.
- **Shared by all shells:** `state.js`, a new `src/controller.js` (store + actions, moved out of `main.js`), `lib/*`, `i18n.js`, the locales, `styles/tokens.css`, `styles/base.css`, the global component classes, and the trim waveform (the mobile shell reuses `ui/trim-panel.js` through a new `variant:'compact'` option, so waveform, handles, keyboard sliders and preview are not rewritten).
- **App only, through a platform adapter** (`src/platform/`): platform-link resolving, save, share, set-as-sound, share-sheet intake, back button, clipboard, engine version/update. The web adapter wraps today's code (helper/cobalt, `saveBlob`, `navigator.share`). `@capacitor/core` is loaded with a **dynamic import only in the android adapter**, so the web bundle does not grow.

### 3.3 Screens and flow (single-flow stepper, 3 screens instead of 4 cards)
```
[Home] --(link/file/share)--> [Loading] --> [Edit] --(Convert)--> [Working] --> [Result]
   ^                                          |                                   |
   +------------------- New (+) -------------+-----------------------------------+
```
State mapping: `status idle|error(where=source)` → Home; `fetching|decoding` → Loading overlay on Home; `ready|loading-engine|converting|error(where=export)` → Edit (bottom bar shows progress); `done` → Result. No new store fields: the screen is derived from `status` and `result`. `step` is kept for the desktop shell.

**Top app bar (56dp + `env(safe-area-inset-top)`)** shows at most 3 elements: left = back arrow (Edit/Result) or the logo (Home); centre = short screen title (Home: "ToneCut"; Edit: the file name, truncated; Result: "Done"); right = **one** gear icon that opens the Settings sheet. The phase-1 header controls (TH/EN segmented toggle, theme cycle, settings) collapse into that gear. Hero, privacy paragraph, stepper and footer **disappear**: privacy shows as a lock glyph chip on Home ("on-device"); the disclaimer and the source link move into the Settings sheet "About" row.

**Home (empty state)**
- One large rounded input "Paste a link" with a trailing **paste** icon button (clipboard glyph; app reads through the plugin, web through `navigator.clipboard.readText` when available) and a **go** arrow button that appears when there is text.
- Two large tiles in a 2-column grid (min 152×112dp each), icon above label: **Link** (link glyph, focuses input + paste) and **File** (folder-music glyph, opens the file picker).
- Under them, a muted hint row with a share glyph: "Share from YouTube → ToneCut" (app only; web: "or drop a file", hidden on touch).
- Lock chip: "Processed on your device". Supported services appear as one muted text line ("YouTube, TikTok, Facebook…"). Do not use third-party logos.
- Web `mobile` shell, platform link, no helper: the phase-1 no-backend card becomes a compact sheet ("Use the Android app" + "Open file instead"); the desktop helper flow does not apply on phones.

**Loading (overlay card on Home)**: a big circular progress (download % or indeterminate), the phase label ("Downloading…", "Reading audio…"), a cancel **×** icon button (48dp).

**Edit**
1. Waveform card: full width, 120dp tall, time ruler above (existing), playhead, accent selection, two handles with a large 48dp hit area. Below it, a row: `[−]` start time `[+]` · centre **play/pause** button 56dp · `[−]` end time `[+]` (±0.1 s per tap; long-press repeats). The duration read-out sits under the row in tabular numbers and turns warning colour over the preset limit.
2. Fade row: two toggle chips with glyphs **fade-in** ◢ and **fade-out** ◣; tap cycles 0 → 1 → 2 → 3 s → 0 and shows the value in the chip ("1s"). Fine control (0.5 s steps, up to 5 s) lives in the Options sheet.
3. **"Use as" preset row** (horizontal, snap-scroll, all 5 visible at 360dp in a 5-column grid of 64dp icon tiles, labels underneath, `aria-pressed`): **Ringtone iPhone** (phone + apple-free "i" badge glyph, M4R), **Ringtone Android** (bell, MP3), **Notification** (chat bubble with dot, OGG), **Alarm** (alarm clock, MP3, new preset), **Full song** (music note, MP3). In the app the "Use as" choice also preselects the MediaStore collection and the set-as action on Result.
4. One **format chip** under the presets, showing the current choice ("MP3 · 192 kbps", file glyph + chevron). Tapping it opens the **Options sheet**: format grid (7 formats, 4 columns), quality as a segmented control (hidden for lossless → "Lossless" badge), normalize switch with a loudness glyph, precise fade sliders, file name field with fixed extension. This sheet replaces phase-1's Format card.
5. **Bottom action bar** (fixed, 72dp + `env(safe-area-inset-bottom)`): one full-width primary button with a scissors+arrow glyph: "Convert". During `loading-engine`/`converting` it turns into a progress bar with the phase label and percentage, plus a cancel **×** at the end. Errors where=export show as an inline alert above the bar with a retry icon.

**Result**
- Large preview card: play/pause 64dp, mini waveform of the selection with a progress fill, file name with a **pencil** icon (rename inline), meta "M4R · 0:30 · 812 KB".
- Action grid (2×2 tiles, icon + label, 48dp+): **Save** (download-to-device glyph; app: MediaStore into the preset's collection with a toast "Saved to Ringtones"; web: `saveBlob`), **Share** (share glyph; app: native chooser; web: `navigator.share({files})` if `canShare`, else hidden), **Set as…** (bell-check glyph; app only; opens a small sheet: Ringtone / Notification / Alarm, preselected from the preset; web shows the phase-1 how-to text instead, with an info glyph), **New** (plus glyph → reset).
- Secondary text button "Edit again" (back to Edit, keeps the source).

**Settings sheet** (from the gear; a bottom sheet, `<dialog>`): row 1 Theme as 3 icon segments **sun / moon / auto (half-circle)**; row 2 Language as **TH / EN** segments (text, because flags are not languages); app only: row "Download engine" with yt-dlp version and an **update** (refresh glyph) button (only if D3 = yes); web desktop keeps the phase-1 helper/cobalt fields (unchanged dialog); About row: version, disclaimer, source link (external-link glyph), privacy text.

### 3.4 Icon system
Inline SVG only (no CDN, no icon font). A new `src/ui/icons.js` exports `icon(name, {size=24, label})`: a 24×24 viewBox, `stroke="currentColor"`, stroke-width 2, round caps/joins, `aria-hidden="true" focusable="false"` (the label goes on the button, not the svg). The glyphs are original drawings in a Lucide-like style (ISC-licensed shapes may be adapted; record credits in README).

| name | meaning / used for |
|---|---|
| `link` | paste-link tile, link input |
| `clipboard` | paste button |
| `arrow-right` | go / submit link |
| `folder-music` | pick file tile |
| `share` | share hint (Home), Share action (Result) |
| `lock` | on-device privacy chip |
| `x` | cancel / close sheet |
| `arrow-left` | back |
| `settings` | gear (Settings sheet) |
| `sun` `moon` `contrast` | theme light / dark / auto |
| `play` `pause` | preview |
| `minus` `plus` | nudge start/end |
| `fade-in` `fade-out` | fade chips |
| `smartphone` | iPhone ringtone preset |
| `bell` | Android ringtone preset, Set as ringtone |
| `message-dot` | notification preset |
| `alarm` | alarm preset |
| `music` | full song preset |
| `file-audio` + `chevron-down` | format chip / options sheet |
| `volume-normalize` | normalize switch |
| `scissors` | Convert button |
| `download` | Save |
| `bell-check` | Set as… |
| `pencil` | rename |
| `refresh` | retry, update engine |
| `plus-circle` | New |
| `check-circle` `alert-triangle` `info` | success / error / help states |
| `external` | source link |

**Labels and access:** every icon-only button has `aria-label` from i18n (`data-i18n-attr="aria-label:…"`) plus `title` for desktop hover. Touch long-press (500 ms) shows a small tooltip bubble with the same label (`src/ui/tooltip.js`, one shared element, `role="tooltip"`, also on focus). Tiles show visible labels; color is never the only signal (pressed state = filled background + check badge). All new keys go into `en.js` and `th.js` with parity (the i18n test checks).

### 3.5 Layout rules (360–412dp phones)
- Container: full width, side padding 16dp; cards radius 20; max content width 480dp (centered on tablets/desktop `mobile` shell).
- Touch targets **≥48×48dp** (raise `--touch` to 48px in mobile/app shells), 8dp minimum spacing between targets.
- The primary action is always in the fixed bottom bar (thumb zone); destructive/secondary actions are top-left (back) or text buttons.
- No horizontal page scroll at 360×640 (the smallest supported size) or at 412×915. The 5 presets fit in one row at 360dp. The usable width is 328dp, so use 5 tiles of 58dp with 6dp gaps (5×58 + 4×6 = 314dp). Tiles grow to 64dp from 390dp. Labels may wrap to 2 lines, at 12px with the line height kept. Test both widths.
- Safe areas: `padding-top: env(safe-area-inset-top)` on the app bar, `padding-bottom: env(safe-area-inset-bottom)` on the bottom bar; `viewport-fit=cover` already set. Capacitor 9 edge-to-edge is on (MainActivity), so the WebView draws under the status/navigation bars; System Bars style follows the theme (light icons in dark mode) through the plugin's `setStyle` at theme change (app adapter).
- Sheets: bottom sheets with a drag handle, max-height 85dvh, focus trapped, Esc/back closes, scrim click closes.
- Motion: screens slide 200ms ease-out (none under reduced motion).

### 3.6 Tokens, light/dark
Reuse `tokens.css` as-is (colours, radii, type scale, spacing). Additions only: `--touch: 48px` and `--bar-h: 72px` in `[data-shell=app],[data-shell=mobile]`; `--tile-radius: 16px`; `--sheet-radius: 24px`. The theme pre-paint script in `index.html` stays. `theme-color` meta updates with the theme (app: also status bar style).

### 3.7 Error states (all `role="alert"`, icon + one sentence + one action button)
| code | mobile shell message action |
|---|---|
| unsupported-url | "This link isn't supported" → Paste again |
| no-backend (web mobile) | "Links need the ToneCut app or a computer" → Get the app / Open file |
| app-ytdlp (new, app) | "Couldn't get the video" + detail toggle → Retry / Update engine (if D3) |
| app-offline (new, app) | "No internet connection" → Retry |
| cors / http / not-media | phase-1 texts → Open file instead |
| decode | "Can't read this file" → Choose another |
| engine / memory / too-large | phase-1 texts; memory → "Try a shorter part" |
| save-denied / write-settings-denied (new, app) | "Permission needed" → Open settings |
New ErrorCodes are added to `ERROR_CODES` in the controller, to error key maps and to both locales.

### 3.8 Back button (app) and history (web mobile)
Order of handling (first match wins):
1. If a sheet or tooltip is open, close it.
2. If a job is running, cancel it (one press).
3. On Result, go back to Edit; the source and settings are kept.
4. On Edit, go to Home with `reset()`, with no confirmation.
5. On Home, call `App.minimizeApp()` (never exit the app). Web mobile: push a history entry per screen so the browser back gesture behaves the same (`popstate` → same router).

---

## 4. Build and release

### 4.1 Repo layout (new or changed)
```
capacitor.config.json            appId (D1), appName "ToneCut", webDir "dist", android.androidScheme "https"
android/                         generated by `npx cap add android` (committed; build outputs gitignored)
  app/src/main/java/.../MainActivity.kt
  app/src/main/java/.../tonecut/ToneCutPlugin.kt   (+ YtDlpRunner.kt, MediaSaver.kt, ShareIntake.kt)
  app/src/main/AndroidManifest.xml  (intent filters, FileProvider, permissions)
  app/build.gradle               ABI splits, signing from env, versionCode/Name from package.json
src/platform/{index.js,web.js,android.js,mock.js}
src/controller.js                (store + actions moved from main.js)
src/shell-mobile/*.js/.css       (screens, sheets, bottom bar, router)
src/ui/icons.js tooltip.js
scripts/prepare-app-dist.mjs     (removes helper files from dist in app mode)
.github/workflows/android.yml
```
`package.json` adds `@capacitor/core`, `@capacitor/cli`, `@capacitor/android`, `@capacitor/app` (all pinned to 9.x exact), scripts `build:app` (`vite build --mode app && node scripts/prepare-app-dist.mjs && npx cap sync android`).

### 4.2 Versioning
`package.json` version is the single source. `versionName` = it; `versionCode` = `major*10000 + minor*100 + patch` (computed in `build.gradle` from `package.json`). App releases use git tags `v0.2.0` etc.

### 4.3 Signing (never committed)
- The keystore is made **once by the user on a machine with a JDK** (or in a one-off manual workflow that prints nothing and uploads nothing): `keytool -genkeypair -v -keystore tonecut-release.jks -alias tonecut -keyalg RSA -keysize 4096 -validity 10000`. Back it up offline (losing it means users must uninstall to update).
- GitHub repo secrets: `ANDROID_KEYSTORE_BASE64`, `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS`, `ANDROID_KEY_PASSWORD`. `.gitignore` adds `*.jks`, `*.keystore`, `android/keystore.properties`, `android/app/build/`, `android/.gradle/`.
- Without secrets (forks, PRs) the workflow builds a **debug-signed** APK artifact only.

### 4.4 Workflow `.github/workflows/android.yml`
Triggers: `push` tags `v*`, `workflow_dispatch`, and `pull_request` paths `android/**`, `src/**` (debug build only). Job `build` (ubuntu-latest): checkout@v4 → setup-node@v4 (node 24, cache npm) → `npm ci` → `npm test` → setup-java@v4 (temurin 21) → android-actions/setup-android@v3 (platforms;android-37, build-tools) → gradle/actions/setup-gradle@v4 → `npm run build:app` → decode keystore to `$RUNNER_TEMP` (only on tag/dispatch with secrets) → `./gradlew assembleRelease` → `apksigner verify --print-certs` → print APK sizes → upload-artifact. Job `release` (tags only, `permissions: contents: write`): `softprops/action-gh-release@v2` with `ToneCut-<ver>-arm64-v8a.apk`, `ToneCut-<ver>-armeabi-v7a.apk` and `SHA256SUMS.txt`. Optional job `smoke` (see 5.2). The Pages workflow stays separate and unchanged.

### 4.5 ABI splits and size
`splits { abi { enable true; reset(); include 'arm64-v8a','armeabi-v7a','x86_64'; universalApk false } }` (x86_64 only for the emulator test, not released). Estimates, **to be measured in CI and recorded in the README**: web assets ≈ 11–13 MB compressed (ffmpeg core 32 MB wasm compresses to ≈ 9–11 MB) + youtubedl-android (Python 3.11 + yt-dlp + QuickJS) ≈ 20–30 MB per ABI → **≈ 35–45 MB per APK with yt-dlp, ≈ 12–15 MB without**. Do not include the youtubedl-android `ffmpeg`/`aria2c` modules (not needed).

### 4.6 Installing (TH/EN, in README and a site page)
TH: 1) เปิดหน้า Releases บนมือถือ ดาวน์โหลด `ToneCut-…-arm64-v8a.apk` (มือถือรุ่นเก่ามากใช้ `armeabi-v7a`) 2) แตะไฟล์ ถ้ามีคำเตือน "ไม่อนุญาตให้ติดตั้งจากแหล่งนี้" ให้แตะ "การตั้งค่า" แล้วเปิด "อนุญาตจากแหล่งนี้" ให้เบราว์เซอร์/ตัวจัดการไฟล์ 3) ถ้าเครื่องแจ้งว่าผู้พัฒนายังไม่ได้ยืนยันตัวตน ให้ทำตามขั้นตอนตามที่ D5 เลือก 4) กด "ติดตั้ง" เปิดแอป.
EN: the same steps in English. Also: how to check SHA-256, how to update (install the new APK over the old one; same signing key).
Site: a "Get the Android app" entry: on the web `mobile` shell a dismissible card on Home (Android UA only, android glyph + download glyph) and, on desktop, a footer link; both point to `https://github.com/MyTanuki/youtube-converter/releases/latest`. Never shown inside the app.

---

## 5. Success criteria

### 5.1 Testable here or in CI
| # | Criterion | How to check |
|---|---|---|
| C1 | `npm ci && npm test` pass, including new tests: `tests/platform.test.mjs` (share-text URL extraction "Title https://youtu.be/x" → URL; adapter selection), `tests/router.test.mjs` (status → screen mapping; back-button order), `tests/presets.test.mjs` (alarm preset; fade chip cycling), i18n parity incl. all new keys | `npm test` exit 0 |
| C2 | `npm run build` (web) output unchanged in behaviour; initial JS still < 150 KB gzip; **no `@capacitor/*` code in the web entry chunk** (only a lazy chunk) | build + inspect `dist/assets` |
| C3 | Phase-1 desktop at 1280×800 looks and works as before (regression): selftest `?selftest=1` passes all 7 formats | browser check |
| C4 | Mobile shell at **360×640, 390×844, 412×915**, light + dark, TH + EN: `scrollWidth <= innerWidth`; every interactive element ≥ 48×48 CSS px (script over `getBoundingClientRect`); every icon-only button has a non-empty localized `aria-label` | browser script with `?shell=mobile` |
| C5 | Full flow in the mobile shell with the fixture: Home → File → Edit (waveform, 0:10.0) → iPhone preset → Convert → Result shows M4R; Save produces a `.m4r` with `ftyp` at bytes 4–8; New returns to Home | browser, `?shell=mobile` |
| C6 | App adapter logic with `?shell=app&platform=mock`: a pasted YouTube URL calls `mock.fetchMedia`, then the existing `fetchMedia(fileUrl)`; share event (url and file) lands on Edit; Save calls `saveToLibrary` with the preset's collection; Set as… opens the sheet; back-button order follows 3.8 | browser + unit tests |
| C7 | Keyboard-only flow works in the mobile shell; long-press/focus shows the tooltip; sheets trap focus and close on Esc | browser |
| C8 | CI workflow on a test tag (or dispatch) builds **signed** arm64-v8a and armeabi-v7a APKs; `apksigner verify` OK; `aapt2 dump badging` shows the package name, `minSdkVersion 26`, `targetSdkVersion 37`, versionCode as computed; sizes printed and within 4.5 | GitHub Actions log |
| C9 | CI smoke (optional but recommended): `reactivecircus/android-emulator-runner` (API 35 x86_64 image, since API 37 images may lag) installs the x86_64 debug APK, launches it, and `adb shell uiautomator dump` contains "ToneCut"; `logcat` has no `chromium` console errors from our origin; an `am start -a android.intent.action.SEND -t text/plain --es android.intent.extra.TEXT "https://youtu.be/…"` lands on the Loading screen | GitHub Actions log |
| C10 | APK contains no helper files, no `server.url`, `allowBackup=false`, `usesCleartextTraffic=false`, debuggable=false; the plugin rejects a non-allowlisted URL and a path outside cacheDir (unit tests for the Kotlin validators: `./gradlew testReleaseUnitTest` in CI) | CI |

### 5.2 Cannot be verified without a real phone (user or tester with a device)
YouTube actually downloading on-device (bot checks, QuickJS, current yt-dlp); real WASM memory/speed on low-end devices; Share from the YouTube app (C9 only simulates the intent); MediaStore saves showing in the system sound picker; WRITE_SETTINGS + RingtoneManager on Samsung/Xiaomi/Oppo skins and dual-SIM; installation UX under developer verification in Thailand (advanced flow / warnings); status-bar/gesture-bar safe areas on notched phones; long-press tooltip feel. These are listed as "not verified" in the final report unless the user tests and reports back with a checklist we provide (`docs/DEVICE-TEST.md`, part of task R2).

---

## 6. Work breakdown

Rule: no two parallel tasks edit the same file. Each task reports files changed and the output of the commands it ran. Sizes: S < 150 lines, M 150–500, L > 500.

| ID | Task | Files (owner) | Depends on | Model | Size |
|---|---|---|---|---|---|
| S1 | **Spike (research only, no repo edits):** confirm youtubedl-android 0.18.1 Maven coordinates, whether QuickJS is bundled and how it is enabled, minSdk of the library, APK size impact, JDK for Capacitor 9.2. Writes its findings as a section appended to this file. | `docs/PHASE2-PLAN.md` (append only) | – | sonnet | S |
| W1 | Extract controller: move store + actions + jobs from `main.js` to `src/controller.js` (`createController({platform}) → {store, actions}`); `loadUrl` asks `platform.resolvePlatformUrl` for platform links when `platform.kind==='android'`; new ErrorCodes; `main.js` becomes bootstrap (shell detection, mounts). Behaviour of desktop unchanged. | `src/main.js`, `src/controller.js`, `src/state.js` | – | sonnet | L (move) |
| W2 | Platform adapters: `web.js` (wraps helper/cobalt/saveBlob/navigator.share/clipboard), `android.js` (registerPlugin('ToneCut') via dynamic import; chunked write; events), `mock.js` (dev/test only, `?platform=mock`), `index.js` (select). Tests `tests/platform.test.mjs`. | `src/platform/*`, `tests/platform.test.mjs` | – (interface below) | sonnet | M |
| W3 | Icons + tooltip: `src/ui/icons.js` (all icons in 3.4), `src/ui/tooltip.js`; add `alarm` preset to `formats.js` + tests; i18n keys for everything in section 3 (both locales) + parity test list | `src/ui/icons.js`, `src/ui/tooltip.js`, `src/lib/formats.js`, `tests/formats.test.mjs`, `src/locales/*`, `tests/i18n.test.mjs` | – | sonnet | M |
| W4 | Trim panel `variant:'compact'` (nudge buttons, fade chips, 48dp hit areas); desktop variant unchanged | `src/ui/trim-panel.js/.css` | – | sonnet | M |
| W5 | Mobile shell: router (status → screen, back order, history), app bar, Home, Loading, Edit (mounts trim compact, preset row, format chip), Options sheet, bottom bar, Result, Settings sheet, "Get the app" card; `src/styles/shell-mobile.css` with tokens additions; `tests/router.test.mjs` | `src/shell-mobile/*`, `src/styles/shell-mobile.css`, `src/styles/tokens.css` (additions only), `tests/router.test.mjs` | W1, W2, W3, W4 | sonnet | L |
| W6 | `index.html`: shell mount points (`#shell-mobile`), theme-color update hook; desktop markup untouched | `index.html` | W5 (ids agreed in W5 brief) | haiku | S |
| A1 | Capacitor scaffold: deps (exact 9.x), `capacitor.config.json`, `npx cap add android`, `vite.config.js` app mode, `scripts/prepare-app-dist.mjs`, `.gitignore`, `build:app` script. Cannot run Gradle locally → only scaffold files; build verified in A5 CI. | `package.json`, `package-lock.json`, `capacitor.config.json`, `vite.config.js`, `.gitignore`, `scripts/prepare-app-dist.mjs`, `android/**` (generated) | S1 | sonnet | M |
| A2 | Native plugin (Kotlin): `ToneCutPlugin` methods per interface below, `YtDlpRunner` (youtubedl-android; argv from HELPER-SPEC; progress; cancel; update if D3), `MediaSaver` (MediaStore, API 26–28 path), `SetSound` (WRITE_SETTINGS flow), `ShareIntake` (intent filters, cold/warm), validators + JVM unit tests; manifest (intent filters, FileProvider, permissions, allowBackup false, network security config); edge-to-edge; build.gradle ABI splits, signing from env, versionCode from package.json | `android/app/**` | A1 | **opus** (security-sensitive native code, no local build) | L |
| A5 | CI: `.github/workflows/android.yml` (build, sign, release, optional emulator smoke), README Android section TH/EN + install steps + size table placeholder, `docs/DEVICE-TEST.md` checklist | `.github/workflows/android.yml`, `README.md`, `docs/DEVICE-TEST.md` | A1 (A2 for a green build) | sonnet | M |
| R1 | **Review 1** (independent, opus): web-side W1–W6 against C1–C7 by running tests and browser checks | – | W1–W6 | opus | – |
| R2 | **Review 2** (independent, opus): A1–A5 against C8–C10 from the CI run (user must push/run the workflow; see D5) + security checklist of 2 | – | A1, A2, A5, R1 fixes | opus | – |

Parallel waves: **Wave 1** = S1, W1, W2, W3, W4 (disjoint files; W2 codes against the interface below, not against W1's code). **Wave 2** = W5 then W6; A1 in parallel with W5 (A1 touches `package.json`/`vite.config.js`, which no W task edits). **Wave 3** = A2, then A5. Only one task at a time runs `npm test`/`npm run build` in the working folder (W5 is the integrator for the web side; A1 does not run the web build until W5 finishes).

### Interfaces fixed now
```js
// src/platform/index.js
export async function getPlatform() // -> Platform (memoized)
// Platform:
{ kind: 'web'|'android'|'mock',
  canResolvePlatformUrls: boolean,
  resolvePlatformUrl(url, {signal, onProgress({ratio, etaSec})}) -> Promise<{fileUrl, filename, size}>, // android/mock
  saveResult({blob, filename, mime, collection:'music'|'ringtones'|'notifications'|'alarms'}) -> Promise<{contentUri?}>,
  canShare(): boolean, shareResult({blob, filename, mime}) -> Promise<void>,
  canSetSound: boolean, setAsSound({contentUri, type:'ringtone'|'notification'|'alarm'}) -> Promise<'set'|'needs-permission'|'unsupported'>,
  onShareReceived(fn({kind:'url', text}|{kind:'file', fileUrl, name, mime, size})) -> unsubscribe,
  onBack(fn) -> unsubscribe, minimize(),
  readClipboard() -> Promise<string|null>,
  engineInfo() -> Promise<{ytdlp?:string}>, updateEngine?() -> Promise<{ytdlp:string}> }
```
Native plugin `ToneCut` methods: `fetchMedia({url}) → {path, filename, size}` (+ event `fetchProgress {ratio, etaSec}`), `cancelFetch()`, `beginWrite({name}) → {id}`, `appendChunk({id, base64})`, `endWrite({id}) → {path}`, `saveToLibrary({path, displayName, mime, collection}) → {contentUri}`, `shareFile({path, mime})`, `setAsSound({contentUri, type}) → {result}`, `openWriteSettings()`, `getPendingShare()` (+ event `shareReceived`), `readClipboard() → {text}`, `ytdlpVersion() → {version}`, `updateYtdlp() → {version}` (only if D3). JS converts paths with `Capacitor.convertFileSrc`. Preset → collection: iphone/android → ringtones, notify → notifications, alarm → alarms, full/custom → music.

### Review checkpoints
After Wave 1 the coordinator runs `npm test` (C1 partial). After W5/W6, R1. After A5's first CI run, R2. Fixes follow the global CLAUDE.md section 5 (same agent via SendMessage for implementation slips; new opus agent on repeat; re-plan on design faults). Max 3 rounds.

**fable?** No signal now: nothing is irreversible except the **signing key** and the **package name (appId)**, and those are user decisions (D1, D5), not planning uncertainty. Raise to fable only if R1/R2 find the plan wrong (e.g. S1 shows youtubedl-android cannot run YouTube on-device, which would invalidate the architecture's main benefit).

---

## 7. Decisions for the user

| # | Decision | Options | Recommendation |
|---|---|---|---|
| D1 | **Package name (appId)**, permanent once users install | e.g. `io.github.mytanuki.tonecut` | `io.github.mytanuki.tonecut` |
| D2 | **Bundle yt-dlp in the APK** (YouTube links work on the phone) | (a) yes, ~35–45 MB per APK, ToS risk on the user; (b) no, file/share-file only, ~12–15 MB | **(a) yes**, it is the main reason to have an app; keep it sideload-only with the disclaimer |
| D3 | **Allow in-app "Update engine"** (downloads new yt-dlp from github.com/yt-dlp at runtime = remote code) | (a) user-tapped, STABLE channel only; (b) never (needs a new APK each time YouTube breaks) | **(a)**, user-tapped only |
| D4 | **Ringtone scope** | (a) Save to Ringtones/Notifications/Alarms + "Set as…" with WRITE_SETTINGS; (b) Save + open sound settings only | **(a)** with the (b) fallback always shown |
| D5 | **Signing + publishing + developer verification** | Keystore: user creates it (we give the command) and adds 4 repo secrets. Releases: GitHub Releases on `v*` tags. Verification in Thailand: (a) register in the Android Developer Console (ID, smooth install); (b) free limited-distribution account (≤20 devices); (c) stay unregistered: users use the "advanced flow" or adb | Keystore by user + GitHub Releases; start with **(c)** and document it, move to (a) if the app is shared widely. The user also decides whether to install JDK 21 + Android Studio locally (not required; CI builds) |
| D6 | **Use the new mobile UI on the website at phone widths too** | yes / app only | **yes** (same code, better phones on the web; desktop unchanged) |

---

## 8. Risks and the minimal-first slice

### Risks
| Risk | Mitigation |
|---|---|
| youtubedl-android lags behind yt-dlp/YouTube (pre-release only; JS runtime) | S1 spike before A2; D3 updater; clear error with "Update engine"; file/share-file path always works |
| No local Android toolchain → first build errors only surface in CI | A1/A2 keep to Capacitor defaults; A5 runs on every PR touching `android/**`; reviewer reads CI logs |
| Capacitor 9 + AGP 9 + R8 strip plugin classes | `@CapacitorPlugin` keep rules; test release build in CI (C8/C9) |
| WASM memory on low-end phones | audio-only YouTube formats; app limits warn 200 MB / block 600 MB input; free input before reading output |
| OEMs ignore RingtoneManager | always show "Open sound settings" + how-to |
| Developer verification blocks normal installs in Thailand | D5; README steps for advanced flow/adb |
| Refactor of `main.js` breaks desktop | W1 is a move with no behaviour change; C3 regression check |
| Share text from YouTube app contains title + URL | URL extraction unit test (C1) |

### Slice 1 (first working APK, smallest useful)
Web: W1, W2 (web + mock + android adapters), W3, W4, W5, W6, with Save + Share + platform links. App: A1, A2 **without** `setAsSound`/WRITE_SETTINGS and **without** `updateYtdlp` (D3/D4 can be added in slice 2), A5 build + release (smoke job optional). Result: a signed APK that opens offline, takes links (yt-dlp), shared links/files and local files, trims, converts, saves to the right MediaStore folder and shares.

### Slice 2
Set as ringtone/notification/alarm (WRITE_SETTINGS), in-app engine update, emulator smoke test in CI, "Get the app" card on the site, real-device checklist pass, size table in README.

---

## 9. S1 spike findings (2026-12-16)

Researcher: sonnet, research only (web pages, GitHub API, Maven Central, npm registry). Nothing was built or run on a device. Every fact below carries a source; "inference" marks my own reading.

### 9.1 Headline
- **YouTube on-device: NOT CONFIRMED.** No device was available and no source proves it for today. What is confirmed is the mechanism: 0.18.1 bundles QuickJS and turns it on by itself, and the yt-dlp zipapp it ships carries the EJS scripts. A Jan 2026 commenter said YouTube worked after updating the library (issue #337), but an Aug 2026 report shows YouTube 403 (issue #357, upstream cause per a commenter). Device test D-1 in `docs/DEVICE-TEST.md` is the only real proof.
- **The library is effectively unmaintained.** The last commit is `Bump version 0.18.1` on **2025-11-16** (GitHub commits API). The "16 Nov" in 1.2 means 2025, so it is 13 months old today. Open issue #363 (Aug 2026) has a commenter calling it "unfortunately inactive these days" and pointing to a fork; I could not find that fork on Maven Central (search returned nothing), so do not depend on it.
- **The bundled yt-dlp is stale.** It is `2025.11.12` (commit "Bump yt-dlp binary 2025.11.12"); the current yt-dlp is `2026.12.12` (2026-12-13) and `2026.12.06` reworked the YouTube player-JS handling and updated ejs to 0.9.0 (yt-dlp releases API). A YouTube extractor that is 13 months old will very likely fail (inference). **So the engine updater (D3) is not optional: without it the YouTube feature is probably dead on day one.** Slice 1 in section 8 must include `updateYtdlp`.

### 9.2 youtubedl-android (yausername), facts
| Item | Finding | Source |
|---|---|---|
| Coordinates | `io.github.junkfood02.youtubedl-android:library:0.18.1`; optional `...:ffmpeg:0.18.1`, `...:aria2c:0.18.1`; `...:common:0.18.1` is pulled in transitively (the library's `.module` file lists it as a dependency); repository `mavenCentral()` | github.com/yausername/youtubedl-android (README), repo1.maven.org/maven2/io/github/junkfood02/youtubedl-android/library/0.18.1/library-0.18.1.module |
| Latest version | 0.18.1 (`maven-metadata.xml` latest/release = 0.18.1, lastUpdated 2025-11-16). Releases are flagged pre-release on GitHub, but Maven Central has them. **Do not use JitPack**: builds for 0.15.0 and later show `Error` there | repo1.maven.org/.../library/maven-metadata.xml, jitpack.io/api/builds/com.github.yausername.youtubedl-android/library |
| minSdk / compileSdk | library `minSdk 24`, `compileSdk 34` (fine for our minSdk 26). Built with Gradle 8.14.3; transitive `kotlin-stdlib-jdk8:1.7.22`, appcompat 1.4.2, core-ktx 1.8.0, jackson-databind 2.11.1, commons-io 2.5 | library/build.gradle.kts, gradle-wrapper.properties, `.module` file |
| Consumer JDK/AGP/Kotlin | The README states none. Inference: a plain AAR works with AGP 9.4.1 / JDK 21 / built-in Kotlin 2.2.10 (the stdlib is resolved upward). Verify in the first CI build |  |
| Manifest/packaging | README: `android:extractNativeLibs="true"` is required (and `requestLegacyExternalStorage` on API 29, which does not apply to us because we write only to `cacheDir`). Reason: Python, ffmpeg and QuickJS are executed from `applicationInfo.nativeLibraryDir`. **A2 must also set `packaging { jniLibs { useLegacyPackaging = true } }`** in `app/build.gradle` so AGP actually extracts them (inference; AGP prefers the DSL over the manifest attribute) | README; YoutubeDL.kt (`binDir = nativeLibraryDir`) |
| Init | `YoutubeDL.getInstance().init(context)` in `Application.onCreate` or the plugin `load()`, inside try/catch `YoutubeDLException`. It unzips `libpython.zip.so` into `noBackupFilesDir/youtubedl-android` the first time (or when the zip size changes), and copies the raw resource `ytdlp` there. Do it off the main thread (it is slow the first time) | README; YoutubeDL.kt |
| Run a request | `val req = YoutubeDLRequest(url); req.addOption("-f", "..."); YoutubeDL.getInstance().execute(req, processId, callback)`. Signature: `execute(request: YoutubeDLRequest, processId: String? = null, callback: ((Float, Long, String) -> Unit)? = null): YoutubeDLResponse` (callback = progress percent 0..100, ETA seconds, the output line; so `ratio = percent/100`). It throws `YoutubeDLException` on a non-zero exit; the response has `.out`, `.err`, `.exitCode` | YoutubeDL.kt, README |
| Custom argv | `req.addOption(name, value)` / `req.addOption(name)`; any yt-dlp flag works, so the HELPER-SPEC argv (`-f "bestaudio[ext=m4a]/bestaudio/best" --no-playlist -I 1 --max-filesize 500M`) can be passed as is | README |
| Output path | The library adds **no** `-o`. A2 must pass `-o <cacheDir>/dl/<id>/media.%(ext)s`. It sets `TMPDIR=cacheDir` and adds `--no-cache-dir` unless `--cache-dir` is given | YoutubeDL.kt |
| Cancel | `YoutubeDL.getInstance().destroyProcessById(processId)` (returns false if the id is unknown). It first runs `pstree -p <pid> \| grep -oP ... \| xargs kill` through `/system/bin/sh` and then `Process.destroy()`. Inference: if `pstree` does not exist on the device the child kill fails silently and only the parent dies. The cancel flow must also delete the partial `dl/<id>` folder | YoutubeDL.kt, release 0.17.4 notes |
| ffmpeg module absent | `--ffmpeg-location <nativeLibraryDir>/libffmpeg.so` is added **unconditionally** even when the module is not included. For our audio-only `bestaudio[ext=m4a]` there is nothing to merge, so it should only warn; confirm in the first real run (a yt-dlp warning, not an error) | YoutubeDL.kt (executeImpl) |
| Version / update | `YoutubeDL.getInstance().version(ctx)` and `versionName(ctx)` return the installed yt-dlp version. `updateYoutubeDL(ctx, UpdateChannel.STABLE): UpdateStatus?` (`DONE` or `ALREADY_UP_TO_DATE`) downloads the release asset named like the bundled binary (the `yt-dlp` zipapp, 3.08 MB for 2026.12.12) from `https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest` into `noBackupFilesDir/youtubedl-android/...`. It does no Python-version check | YoutubeDLUpdater.kt, YoutubeDL.kt |
| Bundled runtime | Python **3.12.11** (not 3.11.10 as written in 1.2: commit "Bump python 3.12.11", also quoted in issue #363), FFmpeg 7.1.1, QuickJS **2025-04-26**, yt-dlp 2025.11.12 | commits API, issue #363, PR #338 |
| 16 KB pages | 0.18.0 added support. Open issue #365 says the **ffmpeg** module's libwebp is still 4 KB aligned; we do not use that module | releases page, issue #365 |

### 9.3 QuickJS and EJS
- **Bundled: CONFIRMED.** PR #338 "Add quickJS" (merged 2025-11-16, closes #337 "[Critical] JS Runtime needed") adds `library/src/main/jniLibs/<abi>/libqjs.so` for arm64-v8a, armeabi-v7a, x86 and x86_64 (about 0.6 to 1.0 MB each) and changes `YoutubeDL.kt`.
- **Enabled automatically: CONFIRMED.** `executeImpl` always adds `request.addOption("--js-runtimes", "quickjs:${quickJsPath!!.absolutePath}")` with `quickJsPath = File(nativeLibraryDir, "libqjs.so")`. **No flag, env var or code is needed from us. A2 must not add its own `--js-runtimes`** (the plan's "plus `--js-runtimes quickjs` if S1 confirms it" is now: not needed). Source: raw.githubusercontent.com/yausername/youtubedl-android/master/library/src/main/java/com/yausername/youtubedl_android/YoutubeDL.kt.
- **EJS scripts: provided by the yt-dlp zipapp, CONFIRMED by documentation.** A maintainer said in #337 that the zipimport binary already bundles them; the yt-dlp EJS wiki says "No additional action required. `yt-dlp-ejs` is bundled with these executables" (official PyInstaller binaries and the zipimport Unix binary). The library's `YoutubeDL.kt` has no EJS code. Because the updater downloads that same official `yt-dlp` asset, an update brings newer EJS scripts too (2026.12.06 moved to ejs 0.9.0). Source: github.com/yt-dlp/yt-dlp/wiki/EJS.
- **QuickJS version fit:** the wiki requires QuickJS >= 2023-12-9 and says builds before 2025-4-26 can take minutes; the bundled build is exactly 2025-04-26, so it is the oldest fast-enough one. Open issue #371 (Oct 2026): `libqjs.so` takes "a couple of seconds" to load per request and is about 3x slower than Node; a commenter says a newer QuickJS is about 50% faster. Acceptable for one download per user action. Log line seen in #337: `[jsc:quickjs] Solving JS challenges using quickjs`.
- **Risk:** yt-dlp raises its minimum JS-runtime or Python version over time (2026.12.x still works with these, as far as the release notes I read show; the 2026.12.06 notes were cut off, so this is not fully checked). If a later yt-dlp needs a newer QuickJS, only a rebuilt library fixes it; with an unmaintained upstream this is the main long-term risk.

### 9.4 APK size per ABI (measured from repo file sizes and release assets)
| Component | arm64-v8a | armeabi-v7a | Source |
|---|---|---|---|
| `libpython.zip.so` (already compressed, will not shrink) | 14.31 MB | 12.82 MB | GitHub contents API, `library/src/main/jniLibs/<abi>` |
| `libqjs.so` | 0.92 MB | 0.63 MB | same |
| `res/raw/ytdlp` (zipapp, one copy for all ABIs) | 3.17 MB | 3.17 MB | `library/src/main/res/raw` |
| **youtubedl-android library, per ABI** | **about 18.4 MB** | **about 16.6 MB** | sum (x86_64: 14.3 + 1.0 + 3.2 = about 18.5 MB) |

- The full `library-0.18.1.aar` is 59,213,110 bytes because it holds all 4 ABIs (Maven Central listing). ABI splits (plan 4.5) remove the other three.
- Not included, as planned: the `ffmpeg` module AAR is about 139 MB (issue #363) and drives the size of other apps. Reference points: Seal 1.13.1 arm64-v8a APK = 41.07 MB (library + ffmpeg + aria2c, 2024); YTDLnis 1.9.1.1 arm64-v8a = 66.7 MB, "izzy" flavour 47.9 MB (full app, 2026-10; GitHub releases API).
- **Updated estimate for ToneCut (supersedes 4.5):** web assets 11-13 MB + Capacitor/WebView glue about 1-2 MB + library 16.6-18.4 MB = **about 30-34 MB per APK (arm64-v8a at the top of the range, armeabi-v7a about 29-31 MB)**, against about 12-15 MB without yt-dlp. The plan's "20-30 MB for yt-dlp" was too high; it is about 17-18 MB. Still to be measured in CI (C8).

### 9.5 Capacitor 9.x
- **Versions (npm registry, 2026-12-16):** `@capacitor/core` **9.2.0**, `@capacitor/cli` **9.2.0** (engines `node >=24.0.0`), `@capacitor/android` **9.2.0** (peer `@capacitor/core ^9.2.0`), `@capacitor/app` **9.0.2** (peer `@capacitor/core >=9.0.0`). Pin exactly: `9.2.0` for the first three, `9.0.2` for app. Sources: registry.npmjs.org/@capacitor/{core,cli,android,app}/latest.
- **JDK: 21 CONFIRMED.** `@capacitor/android@9.2.0` `capacitor/build.gradle` has `sourceCompatibility JavaVersion.VERSION_21` and `targetCompatibility JavaVersion.VERSION_21`, so the build needs a JDK >= 21; use Temurin 21. The upgrade guide itself names no JDK. Source: unpkg.com/@capacitor/android@9.2.0/capacitor/build.gradle.
- **Toolchain (same file and capacitorjs.com/docs/updating/9-0):** AGP **9.4.1**; Gradle wrapper **9.8.2** (`gradle-9.8.2-all.zip`); Kotlin comes built into AGP 9 (guide says Kotlin 2.2.10), so do not apply `kotlin-android` or add `kotlin-stdlib`/`kotlin-gradle-plugin`; compileSdk 37, minSdk 26, targetSdk 37 (AGP infers it from compileSdk); Android Studio 2026.1.4+; Node >= 24. `gradle.properties` flags `android.builtInKotlin=false` and `android.sdk.defaultTargetSdkToCompileSdkIfUnset=false` break the build. Edge-to-edge is enabled in the template `MainActivity`.
- **In-app custom plugin (capacitorjs.com/docs/android/custom-code):** a class that extends `Plugin`, annotated `@CapacitorPlugin(name = "ToneCut")`, with `@PluginMethod()` methods taking `PluginCall`; register it in `MainActivity.onCreate` with `registerPlugin(ToneCutPlugin.class);` **before** `super.onCreate(savedInstanceState)` (Kotlin: `registerPlugin(ToneCutPlugin::class.java)`). The docs show Java only; Kotlin classes work with AGP 9 built-in Kotlin (inference, check in CI). Events: `notifyListeners("fetchProgress", JSObject)`; JS side `registerPlugin('ToneCut')` then `Plugin.addListener(...)`.
- **The injected `window.Capacitor` global: PARTLY (plan 3.2 and 2 need a correction).** I read `native-bridge.js` of `@capacitor/android@9.2.0`. It sets `window.Capacitor` with `convertFileSrc`, `isNativePlatform` (always `true`), `getPlatform` (`'android'`), `isPluginAvailable`, `addListener`/`removeListener`, `nativePromise`, `nativeCallback`, `getServerUrl`, `triggerEvent`. It does **NOT** define `registerPlugin` and does **NOT** assign `Plugins` (those come from `@capacitor/core`: `createCapacitor` reuses `win.Capacitor` and adds `Plugins`, `registerPlugin`, etc.). The official docs only say it "is available at `window.Capacitor`, but the preferred usage ... is to import it". Consequences:
  - Shell detection `window.Capacitor?.isNativePlatform?.()` works as planned (the bridge global exists with no import). Whether the bridge script is injected before the page's module script runs was **not** confirmed from source; to be safe also accept `window.Capacitor?.getPlatform?.() === 'android'` after `DOMContentLoaded`, and check it in the CI smoke test (C9).
  - **The android adapter must `await import('@capacitor/core')`** (about 16 KB unminified, lazy chunk; already the plan) to get `registerPlugin`. Never call `window.Capacitor.registerPlugin` or `Plugins.ToneCut` directly.
  - Optional no-import fallback, undocumented internal API: `Capacitor.nativePromise('ToneCut', method, opts)` and `Capacitor.addListener('ToneCut', event, cb)`. Not recommended; use the import.
  - `convertFileSrc(path)` is on the injected global, so the adapter can use `window.Capacitor.convertFileSrc` without the import.

### 9.6 GitHub Actions versions (latest on 2026-12-16; each major tag verified in the repo's tags list)
| Action | Use | Latest release (date) | Note |
|---|---|---|---|
| `actions/checkout` | `@v7` | v7.0.1 (2026-07-20) | `v7` tag exists; plan said v4 |
| `actions/setup-node` | `@v7` | v7.2.0 (2026-12-02) | node-version 24 |
| `actions/setup-java` | `@v6` | v6.3.0 (2026-11-14) | `distribution: temurin`, `java-version: 21` |
| `android-actions/setup-android` | `@v4` | v4.0.4 (2026-09-17) | plan said v3 |
| `gradle/actions/setup-gradle` | `@v6` | v6.5.0 (2026-12-11) | `v6` tag = v6.5.0; plan said v4 |
| `actions/upload-artifact` | `@v7` | v7.0.2 (2026-10-07) | |
| `softprops/action-gh-release` | `@v3` | v3.0.6 (2026-12-13) | plan said v2 |
| `reactivecircus/android-emulator-runner` | `@v2` | v2.38.0 (2026-07-05) | unchanged major |
Sources: api.github.com/repos/<owner>/<repo>/releases and /tags for each. I did not read each action's `runs.using` (node runtime); the runners handle that. A5 should pin to the major tags above (or to commit SHAs if the user wants supply-chain hardening).

### 9.7 Recommendations per open assumption
- **A1 (Capacitor scaffold):** pin `@capacitor/core|cli|android` = `9.2.0`, `@capacitor/app` = `9.0.2`; Node 24; JDK Temurin 21; take AGP/Gradle/Kotlin from `npx cap add android` (AGP 9.4.1, Gradle 9.8.2, built-in Kotlin); do not add stale AGP flags to `gradle.properties`. Add the youtubedl-android dependency only in A2.
- **A2 (native plugin):** dependency `io.github.junkfood02.youtubedl-android:library:0.18.1` from `mavenCentral()` only (no ffmpeg, no aria2c). Add `useLegacyPackaging = true` and `android:extractNativeLibs="true"`. Init off the main thread. **Do not pass `--js-runtimes`** (the library does). Pass `-o` explicitly. Progress callback gives percent, so `ratio = percent/100`. Cancel with `destroyProcessById` and then delete the partial folder. Implement `ytdlpVersion()` and `updateYtdlp()` in slice 1, not slice 2 (see below). Keep R8 keep rules for `com.yausername.**` (the library ships `-keep class com.yausername.** { *; }` in its `proguard-rules.pro`; add the same to the app rules to be safe). Expect a yt-dlp warning about the missing `libffmpeg.so`; treat only a non-zero exit as failure.
- **A5 (CI):** use the versions in 9.6; `java-version: 21`; add an `assembleRelease` size print per ABI to confirm the 9.4 estimate (C8). The emulator smoke test cannot prove YouTube (no real YouTube session in CI, and it would hit bot checks), so keep it to C9 as written.
- **D3 changes meaning:** bundled yt-dlp is 13 months old, so "Update engine" is required for the YouTube feature, not a nicety. Recommend: still user-tapped, but (a) on `app-ytdlp` errors show "Update engine" as the primary action, (b) show the engine version on the Settings sheet, (c) offer a one-time "Update now?" prompt at the first platform-link attempt. This keeps the plan's rule that nothing downloads code without a tap. `UpdateChannel.STABLE` is right; if YouTube breaks between stable releases, `UpdateChannel.NIGHTLY`/`MASTER` exist in the library (`MASTER` added in 0.16.0) and could be an Advanced option later.
- **D2 stays yes, with a stated condition:** the APK should ship yt-dlp only if the user accepts that (1) the lib is unmaintained and may need replacing if yt-dlp raises Python/QuickJS requirements, (2) YouTube works only after the first engine update, and (3) this is unverified until a real device test (D-1). If that is not acceptable, the fallback is (b) in D2: file and share-file only, 12-15 MB, with no YouTube risk.

### 9.8 Plan changes implied
1. Section 1.2: write "0.18.1 = 2025-11-16, project inactive since then", Python 3.12.11, QuickJS 2025-04-26, and replace "assumption to verify" with: QuickJS bundled and auto-enabled (no flag), EJS inside the yt-dlp zipapp.
2. Section 2 (Platform links): remove "plus `--js-runtimes quickjs` if S1 confirms it"; add `-o <cacheDir>/dl/<id>/media.%(ext)s`.
3. Section 8 Slice 1: move `updateYtdlp`/`ytdlpVersion` and the Settings "Update engine" row into slice 1 (D3 = yes is effectively required for YouTube).
4. Section 4.4: update action versions to 9.6; JDK 21 is confirmed.
5. Section 4.5: replace the size estimate with 9.4 (about 30-34 MB per APK, library about 17-18 MB per ABI).
6. Sections 2 and 3.2: the android adapter must import `@capacitor/core` (dynamic) for `registerPlugin`; only `isNativePlatform`/`getPlatform`/`convertFileSrc` are safe to use from the bare global.
7. Section 5.2: add "YouTube download works after engine update" as device test D-1 (still unverified). No change to the architecture (a); no signal to move to `fable`: S1 did not show that youtubedl-android cannot work, only that it is stale and unverified, and the file/share-file path keeps the app useful either way.

### 9.9 Sources
github.com/yausername/youtubedl-android (README, `library/build.gradle.kts`, `YoutubeDL.kt`, `YoutubeDLUpdater.kt`, `library/proguard-rules.pro`, `gradle/wrapper/gradle-wrapper.properties`, jniLibs/res-raw contents via api.github.com/repos/yausername/youtubedl-android/contents/..., /commits, /releases, issues #337 #357 #363 #365 #371, PR #338); repo1.maven.org/maven2/io/github/junkfood02/youtubedl-android/library/ (maven-metadata.xml, 0.18.1 listing and `.module`); jitpack.io/api/builds/com.github.yausername.youtubedl-android/library; github.com/yt-dlp/yt-dlp/wiki/EJS; api.github.com/repos/yt-dlp/yt-dlp/releases; api.github.com/repos/deniscerri/ytdlnis/releases and /JunkFood02/Seal/releases; github.com/deniscerri/ytdlnis (README); capacitorjs.com/docs/updating/9-0, /docs/android, /docs/android/custom-code, /docs/core-apis/web; unpkg.com/@capacitor/android@9.2.0/capacitor/build.gradle and `.../src/main/assets/native-bridge.js`; unpkg.com/@capacitor/core@9.2.0/dist/index.js; registry.npmjs.org/@capacitor/{core,cli,android,app}/latest; api.github.com/repos/{actions/checkout, actions/setup-node, actions/setup-java, android-actions/setup-android, gradle/actions, actions/upload-artifact, softprops/action-gh-release, ReactiveCircus/android-emulator-runner}/releases and /tags.
