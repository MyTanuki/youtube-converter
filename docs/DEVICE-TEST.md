# ToneCut Android: real-device test checklist / รายการทดสอบบนมือถือจริง

These checks cannot be done in CI or on a desktop. They are the items listed in `docs/PHASE2-PLAN.md` section 5.2. Until someone runs them and reports back, they stay **not verified**.
รายการนี้ทดสอบใน CI หรือบนคอมพิวเตอร์ไม่ได้ ตรงกับข้อ 5.2 ของแผน ถ้ายังไม่มีใครทดสอบและรายงานกลับ จะถือว่า **ยังไม่ได้ตรวจ**

## How to use / วิธีใช้
- Test with a **release-signed arm64-v8a APK from GitHub Releases** (see the README for the install steps and checksum). Use `armeabi-v7a` only on an old 32-bit phone.
- For each item: do the steps, compare with **Expected**, and fill the **Result** table (device, Android version, PASS / FAIL / N/A, notes). Copy the table once per phone, or fill one row per phone.
- Items marked **(slice 2)** need features that the first APK may not have yet (Set as ringtone, in-app engine update outside the error flow). Mark them N/A if the button does not exist.
- Use only content you own or have permission to use. Use short clips to keep tests quick; use your own YouTube video or one with a licence that allows it.
- Do not post your private links, account details or personal files in reports.

Result values: `PASS`, `FAIL`, `N/A` (feature or device not applicable), `NOT RUN`.

### Test phone (fill once per phone / กรอกหนึ่งครั้งต่อเครื่อง)
| Field | Value |
|---|---|
| Phone model | |
| Brand skin (One UI / HyperOS / MIUI / ColorOS / other) and version | |
| Android version / security patch | |
| ABI (`arm64-v8a` / `armeabi-v7a`) | |
| RAM / free storage | |
| Dual SIM? (yes/no, which slots are active) | |
| Navigation (3-button / gestures) | |
| ToneCut version (package.json version in the file name) | |
| Network (Wi-Fi / mobile data) | |

---

## 1. Install under developer verification (Thailand) / ติดตั้งภายใต้ Google developer verification
Goal: learn what a normal user actually sees when installing the sideloaded APK. This is the least known item (Google's rules may have changed: check current Google documentation).
Steps
1. On the phone, open the GitHub Releases page in the browser and download `ToneCut-<ver>-arm64-v8a.apk` and `SHA256SUMS.txt`.
2. Verify the checksum (on a computer with the same files: `sha256sum -c SHA256SUMS.txt` or `certutil -hashfile <file> SHA256`).
3. Tap the APK. If Android blocks "install from this source", allow it for the browser or file manager only.
4. Note every warning, screen or waiting period shown (developer not verified, Play Protect, "advanced flow", countdown, etc.). Take screenshots.
5. If a normal install is blocked, try the "advanced flow" Google describes for your phone, and separately `adb install -r <file>` from a computer.
6. Open the app once.
Expected: the app installs by at least one documented route (normal tap, advanced flow, or adb). The checksum matches. No crash on first open. The app name is "ToneCut" and the icon shows.
Record: which route worked, the exact wording of each warning, how long any waiting period took.

| Device / Android | Route that worked (tap / advanced flow / adb) | Result | Notes |
|---|---|---|---|
| | | | |

### 1b. Update over the old APK
Steps: install an older release, add a saved file, then install the newer APK on top (same route as above).
Expected: it installs as an update, the app opens, no uninstall was needed.

| Device / Android | Result | Notes |
|---|---|---|
| | | |

## 2. First run and offline start / เปิดครั้งแรกและเปิดแบบออฟไลน์
Steps: open the app on Wi-Fi. Close it fully (swipe from recents). Turn on airplane mode. Open it again and pick a local audio file.
Expected: the home screen appears with no network (the web files are inside the APK). Picking a local file works offline. No blank white screen. Language follows the phone or the setting you choose (TH/EN), theme follows the system or the setting.

| Device / Android | Result | Notes |
|---|---|---|
| | | |

## 3. YouTube link download, including "Update engine" / ดาวน์โหลดลิงก์ YouTube และอัปเดตเอนจิน
This is test **D-1** from the plan. The bundled yt-dlp is about 13 months old, so YouTube is expected to fail until the engine is updated. Needs internet.
Steps
1. Copy a YouTube watch URL (a short video you may use). Open ToneCut and paste it, then press go.
2. Note the result **before** updating the engine (error code or message).
3. Open Settings (gear icon) and find the download engine row. Note the yt-dlp version shown. Tap **Update engine** and wait for it to finish. Note the new version.
4. Paste the same link again.
5. Try a second URL form (`https://youtu.be/...`) and a link with a playlist parameter (`&list=...`).
6. While a download runs, tap the cancel (x) button once.
Expected
- After the engine update, the link downloads with a progress indicator, then the Edit screen shows a waveform and the right duration.
- Only one video is fetched for a playlist link.
- Cancel stops the download and returns to Home with no error loop.
- An unsupported or private video shows a clear error message with a Retry or Update engine action, not a blank screen.
Record: yt-dlp version before and after, whether YouTube worked before and after, and the error text if it failed. Failures here may need a newer yt-dlp or library rather than an app fix.

| Device / Android | Before update | yt-dlp before to after | After update | Result | Notes |
|---|---|---|---|---|---|
| | | | | | |

## 4. Share from the YouTube app / แชร์จากแอป YouTube
Steps
1. Open the YouTube app, open a video, tap Share and pick **ToneCut** (it may be under "More"). Test twice: with ToneCut **closed** (cold start) and with ToneCut **already open** (warm start).
2. Also share a link from a browser (Chrome share sheet).
3. Share a local audio or video file from the Files app or Gallery to ToneCut.
Expected: ToneCut opens (or comes to the front) and starts loading the shared link or file by itself, even though the YouTube share text contains a title as well as the URL. A shared file lands on the Edit screen.

| Device / Android | Cold start | Warm start | Browser share | File share | Result | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |

## 5. Local file / ไฟล์ในเครื่อง
Steps: tap the File tile and pick (a) an MP3, (b) an M4A, (c) an MP4 video, (d) a file from a cloud provider such as Google Drive (it downloads on demand), (e) a file with a long Thai name.
Expected: each file opens on the Edit screen with a waveform and duration. A file that cannot be read shows "Can't read this file" with an action to choose another, not a crash.

| Device / Android | mp3 | m4a | mp4 | cloud file | Thai name | Result / Notes |
|---|---|---|---|---|---|---|
| | | | | | | |

## 6. Trim, convert and save / ตัด แปลง และบันทึก
Steps
1. Load a 1 to 3 minute file. Drag the handles, use the minus / plus nudge buttons, and use play to preview.
2. Turn fade in and fade out on (tap the chips) and check by listening.
3. Convert with each preset: iPhone ringtone (M4R), Android ringtone (MP3), Notification (OGG), Alarm (MP3), Full song (MP3). Also try WAV, FLAC and Opus from the Options sheet.
4. On Result: play the preview, rename the file, tap **Save**, then **Share** (send to yourself, for example Gmail or Drive).
5. Tap **New** and then repeat once with **Edit again**.
Expected
- The converted clip has the selected length and fades; progress shows during conversion; the preview plays the same audio that gets saved.
- **Save** shows a message with the folder (for example "Saved to Ringtones") and does not need a permission prompt on Android 10 or newer. On Android 9 or older it asks for storage permission once.
- The saved file plays in a music player; the M4R file is named `.m4r`.
- **Share** opens the Android share sheet with the file attached.

| Device / Android | Presets tried | Save OK | Share OK | Result | Notes |
|---|---|---|---|---|---|
| | | | | | |

## 7. Saved files visible in the system sound picker / ไฟล์ที่บันทึกแสดงในตัวเลือกเสียงของระบบ
Steps: after saving a clip from each preset, open Android **Settings, Sound, Ringtone** (and **Notification sound**, **Alarm sound**) and look for the file. Also open the Files app and the music player.
Expected
- Ringtone and Android-ringtone presets are listed in the ringtone picker (folder `Ringtones`).
- Notification preset is listed in the notification sound picker (folder `Notifications`).
- Alarm preset is listed in the alarm sound picker (folder `Alarms`).
- Full song appears in the music player (folder `Music/ToneCut`).
- Titles are readable (Thai names too). The picker may need a few seconds, or opening "My files" / "Add from device" in the picker on some skins.

| Device / Android | Ringtones | Notifications | Alarms | Music/ToneCut | Result | Notes |
|---|---|---|---|---|---|---|
| | | | | | | |

## 8. Set as ringtone / notification / alarm, by phone brand (slice 2) / ตั้งเป็นริงโทน/เสียงแจ้งเตือน/นาฬิกาปลุก
Skip (N/A) if the Result screen has no "Set as" action; then test the "Open sound settings" fallback and the how-to text instead.
Steps (per phone)
1. On Result tap **Set as...** and pick Ringtone. The first time, Android should send you to "Modify system settings" for ToneCut: allow it, press back, and confirm the app continues.
2. Check in Settings, Sound, Ringtone that the clip is now selected. Call the phone from another number to hear it.
3. Repeat for Notification and Alarm (set an alarm 1 minute ahead to hear it).
4. Refuse the permission once and check the app shows "Permission needed" with an Open settings action.
Expected: the sound is set for the chosen type, or the app clearly falls back to opening the sound settings with a how-to. No silent success when nothing changed.

Dual-SIM notes
- Many dual-SIM phones keep a separate ringtone per SIM. After "Set as ringtone", check **both** SIM entries (Settings, Sound, Ringtone, SIM 1 / SIM 2). Record which SIM changed.
- Check which SIM is the default for calls; some skins apply the change only to SIM 1.
- Notification and alarm sounds are usually shared; record if not.

| Brand skin | Device / Android | Ringtone set? | SIM 1 | SIM 2 | Notification set? | Alarm set? | Fallback shown if it failed? | Result | Notes |
|---|---|---|---|---|---|---|---|---|---|
| Samsung (One UI) | | | | | | | | | |
| Xiaomi / Redmi / POCO (HyperOS or MIUI) | | | | | | | | | |
| Oppo / realme / OnePlus (ColorOS) | | | | | | | | | |
| Other: | | | | | | | | | |

Known risk from the plan: some skins ignore or override `RingtoneManager` or need a manual step in their own sound settings. Record the exact path the skin needs.

## 9. Safe areas and gesture bar / ขอบจอ รอยบาก และแถบท่าทาง
Steps: use the phone in 3-button navigation and again in gesture navigation, in light and dark theme. Check Home, Edit, Result, the Options sheet and the Settings sheet. Also check a phone with a notch or punch-hole camera, and landscape.
Expected: the top bar is not under the status bar or camera cut-out; the bottom Convert / progress bar is not under the gesture bar or navigation buttons; nothing is cut off at the sides in landscape; status-bar and navigation-bar icons are readable in both themes (light icons on dark theme).

| Device / Android | Navigation mode | Notch / punch-hole | Top OK | Bottom OK | Landscape OK | Result | Notes |
|---|---|---|---|---|---|---|---|
| | | | | | | | |

## 10. Long-press tooltips and touch targets / คำอธิบายเมื่อกดค้างและขนาดปุ่ม
Steps: long-press (about half a second) each icon-only button: gear, paste, back, cancel (x), play/pause, minus / plus, fade chips, Save / Share / Set as / New.
Expected: a small label appears with the button's name in the current language; it disappears when you lift your finger; a normal tap still works and is not blocked by the tooltip. Buttons are comfortable to hit with a thumb (about 48 dp). With TalkBack on, icon buttons are announced by name.

| Device / Android | Tooltips OK | Targets comfortable | TalkBack names | Result | Notes |
|---|---|---|---|---|---|
| | | | | | |

## 11. Rotate and Back button / หมุนจอและปุ่มย้อนกลับ
Steps
1. On Edit, rotate to landscape and back, mid-way through selecting a clip and also during a conversion.
2. Press Back (or the back gesture) on each screen: with a sheet open, during a download or conversion, on Result, on Edit, on Home.
3. Switch to another app during conversion and come back.
Expected
- Rotation keeps the loaded file, selection and settings; a running job continues; no reload to Home.
- Back order: close sheet or tooltip; cancel a running job (one press); Result goes back to Edit; Edit goes to Home; Home sends the app to the background (it never exits with a dialog).
- Returning from another app does not lose the work.

| Device / Android | Rotation | Back sequence | Switch app | Result | Notes |
|---|---|---|---|---|---|
| | | | | | |

## 12. Low memory and large files / หน่วยความจำน้อยและไฟล์ใหญ่
The app converts inside the WebView, so memory is limited. Plan limits: a warning around 200 MB input and a block around 600 MB.
Steps
1. Load a long audio file (for example 1 hour of audio, roughly 60 to 100 MB) and convert a short clip from it.
2. Load a large video (about 150 to 300 MB). Note whether it warns or loads.
3. Try a file above 600 MB (a block is expected).
4. On a low-RAM phone (3 GB or less), open several other apps first, then repeat step 1.
5. Check storage: after several conversions, look at Settings, Apps, ToneCut, Storage and note cache size; use "Clear cache" and confirm the app still works.
Expected: large files give a clear warning or an error like "Try a shorter part" instead of a freeze or a silent crash; after an error the app is still usable (back to Home or Edit); if Android kills the app in the background, it reopens cleanly.
Record: file sizes, time to load and convert, and any crash or "app not responding" prompt.

| Device / RAM | File size and type | Load time | Convert time | Result | Notes |
|---|---|---|---|---|---|
| | | | | | |

---

## Report template / แบบฟอร์มรายงานกลับ
Copy this, fill it, and send it back (for example as a GitHub issue; do not include private links or personal files).

```
ToneCut device test report
Date:
Tester:

Phone: <brand model>      Skin/Android: <e.g. One UI 8 / Android 16>    ABI: <arm64-v8a>
RAM/Storage free:         Dual SIM: <yes/no>        Navigation: <3-button/gestures>
ToneCut version:          Install route: <tap / advanced flow / adb>      SHA-256 matched: <yes/no>

| # | Item                                   | Result (PASS/FAIL/N/A/NOT RUN) | Notes (what you saw) |
|---|----------------------------------------|--------------------------------|----------------------|
| 1 | Install under developer verification   |                                |                      |
| 1b| Update over old APK                    |                                |                      |
| 2 | First run / offline start              |                                |                      |
| 3 | YouTube link + Update engine (D-1)     |                                | yt-dlp before -> after: |
| 4 | Share from YouTube app (cold / warm)   |                                |                      |
| 5 | Local file (mp3/m4a/mp4/cloud/Thai)    |                                |                      |
| 6 | Trim / convert / save / share          |                                |                      |
| 7 | Files visible in sound picker          |                                |                      |
| 8 | Set as ringtone/notif/alarm, dual SIM  |                                |                      |
| 9 | Safe areas / gesture bar               |                                |                      |
|10 | Long-press tooltips / touch targets    |                                |                      |
|11 | Rotate / Back button                   |                                |                      |
|12 | Low memory / large files               |                                |                      |

Failures (for each FAIL: steps, expected, actual, screenshot or screen recording):

Logs (optional, for crashes; needs a computer, USB debugging on, and adb):
  adb logcat -d > tonecut-logcat.txt        (check it for personal data before sharing)

Other observations:
```
