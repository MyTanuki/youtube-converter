# ToneCut — แปลงวิดีโอเป็นไฟล์เสียง & ริงโทน

![ภาพหน้าจอ ToneCut](docs/screenshot-placeholder.png)

> ภาพหน้าจอยังไม่ได้เพิ่ม (placeholder)

**เว็บใช้งาน (Live):** `https://<owner>.github.io/youtube-converter/`

## คุณสมบัติ
- อัปโหลดไฟล์วิดีโอหรือเสียง หรือวางลิงก์ไฟล์มีเดียโดยตรง
- ตัดช่วงเสียงด้วย waveform พร้อม fade in / fade out
- ตั้งค่าริงโทน iPhone (M4R) และ Android ได้ในคลิกเดียว
- รองรับ MP3, M4A, M4R, WAV, OGG, FLAC และ Opus
- สลับภาษาไทย / อังกฤษ และธีมสว่าง / มืด
- ประมวลผลบนเครื่องของคุณ ไม่มีการอัปโหลดไฟล์ไปยังเซิร์ฟเวอร์

## วิธีการทำงาน
ToneCut ใช้ [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (single-thread) ทำงานในเบราว์เซอร์ ครั้งแรกที่ใช้งานจะดาวน์โหลดเอนจินประมาณ 31 MB และแคชไว้ในเครื่องสำหรับครั้งถัดไป

## ความเป็นส่วนตัว
- ไฟล์ของคุณถูกแปลงในเบราว์เซอร์เท่านั้น ไม่ถูกส่งไปยังเซิร์ฟเวอร์ของ ToneCut
- การดึงเสียงจากลิงก์แพลตฟอร์ม (YouTube, TikTok ฯลฯ) ต้องผ่าน cobalt backend ที่คุณตั้งค่าเอง ซึ่งจะเห็นลิงก์ที่คุณส่งเข้าไป

## ลิงก์แพลตฟอร์มและตัวช่วยบนเครื่อง
เว็บแบบ static (GitHub Pages) ดึงไฟล์จาก YouTube โดยตรงไม่ได้ และ cobalt สาธารณะ (api.cobalt.tools) ต้องใช้ token จาก Turnstile จึงใช้กับเว็บนี้ไม่ได้ วิธีที่แนะนำคือรัน **ตัวช่วยบนเครื่อง** ของคุณเอง หรือจะตั้ง cobalt เองก็ได้ (ดูหัวข้อท้ายสุด)
- ค่าเริ่มต้นไม่มี backend ลิงก์แพลตฟอร์มจะแสดงการ์ดให้ติดตั้งตัวช่วย ตั้งค่า server หรืออัปโหลดไฟล์แทน

### ตัวช่วยบนเครื่อง (เดสก์ท็อป)
ตัวช่วยเป็นสคริปต์ Node.js ไฟล์เดียว ไม่มี dependency ทำงานบนเครื่องของคุณ เรียกใช้ yt-dlp และพูดโปรโตคอลเดียวกับ cobalt ที่เว็บใช้อยู่ เว็บจะตรวจพบตัวช่วยที่ `http://127.0.0.1:9876/` โดยอัตโนมัติ

**วิธีที่ง่ายที่สุด (Windows) ไม่ต้องใช้ PowerShell**
1. กดปุ่ม **ดาวน์โหลด ToneCut Helper** ในเว็บ (ได้ไฟล์ `ToneCut-Helper.cmd`)
2. ดับเบิลคลิกไฟล์นั้น ถ้า Windows ขึ้นว่า **"Windows protected your PC"** (SmartScreen) ให้กด **More info** แล้วกด **Run anyway** ถ้าเบราว์เซอร์ถามตอนดาวน์โหลด ให้เลือกเก็บไฟล์ไว้ (Keep) ครั้งแรกจะดาวน์โหลดประมาณ 50 MB (Node.js แบบพกพา และ yt-dlp) ตรวจ checksum SHA-256 ทุกไฟล์ แล้วเปิดตัวช่วย
3. กลับมาที่เว็บแล้วกด **Connect helper** ค้างหน้าต่างสีดำนั้นไว้ระหว่างใช้งาน ปิดหน้าต่างหรือกด Ctrl+C เมื่อต้องการหยุด

ไฟล์นี้ติดตั้งทุกอย่างไว้ในโฟลเดอร์ `%LOCALAPPDATA%\ToneCut` เท่านั้น ไม่ติดตั้งอะไรลงระบบ ไม่ต้องใช้สิทธิ์ผู้ดูแลระบบ ไม่ต้องใช้ winget และไม่เรียก PowerShell ทุกครั้งที่เริ่มทำงาน ตัวช่วยจะอัปเดตตัวเองให้ และอัปเดต yt-dlp ให้เมื่อไฟล์ yt-dlp เก่ากว่า 3 วัน ไฟล์เป็นข้อความธรรมดา เปิดอ่านด้วย Notepad ได้

**ตั้งค่าครั้งเดียว ครั้งต่อไปหน้าเว็บเปิด helper ให้เอง**
- ตอนดับเบิลคลิกครั้งแรก ไฟล์จะคัดลอกตัวเองไปไว้ที่ `%LOCALAPPDATA%\ToneCut\ToneCut-Helper.cmd` และลงทะเบียนลิงก์ชนิด `tonecut:` ให้ผู้ใช้ Windows คนปัจจุบันเท่านั้น (เขียนแค่ HKCU ไม่ต้องใช้สิทธิ์ผู้ดูแลระบบ)
- ครั้งต่อไป เมื่อ helper ยังไม่ทำงาน หน้าเว็บจะเปิดให้เองตอนกด **Connect helper** (หรือ **Start helper**) เบราว์เซอร์จะถามครั้งเดียวว่าหน้านี้เปิด ToneCut Helper ได้ไหม ให้เลือก **Open** และติ๊ก **Always allow** (อนุญาตเสมอ) ครั้งต่อ ๆ ไปจะไม่ถามอีก
- helper ที่เปิดให้เองจะอยู่ในหน้าต่างที่ **ย่อไว้ที่แถบงาน (taskbar)** เห็นและปิดเองได้ตลอด และ **ปิดตัวเองหลังไม่มีการใช้งาน 2 ชั่วโมง** (ไม่มีคำขอและไม่มีงานค้าง) แล้วหน้าเว็บจะเปิดใหม่ให้เมื่อต้องใช้
- ลิงก์ `tonecut:` **ไม่สนใจข้อมูลใด ๆ ในลิงก์** มันรันไฟล์ที่คัดลอกไว้ด้วยคำว่า `background` เท่านั้น ลิงก์จากเว็บใดก็ส่งอะไรเข้าไปในคำสั่งไม่ได้
- **ถอนการติดตั้ง** เปิด Command Prompt แล้วรัน `"%LOCALAPPDATA%\ToneCut\ToneCut-Helper.cmd" uninstall` จะลบลิงก์ `tonecut:` ออกจาก registry และบอกโฟลเดอร์ที่ต้องลบ (ไม่ลบไฟล์ให้) จากนั้นปิดหน้าต่าง helper แล้วลบโฟลเดอร์ `%LOCALAPPDATA%\ToneCut` เอง

**สำหรับนักพัฒนา / macOS / Linux: รันเองด้วย Node และ yt-dlp ของคุณ**

ข้อกำหนด: Node.js 22 ขึ้นไป และ yt-dlp (แนะนำเวอร์ชัน 2025.11.12 ขึ้นไป)

ติดตั้ง (Windows PowerShell)
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id yt-dlp.yt-dlp
```
หรือจะติดตั้ง yt-dlp ด้วย `py -m pip install -U "yt-dlp[default]"` แทนคำสั่ง winget ตัวที่สองก็ได้

**ปิดหน้าต่าง PowerShell นี้แล้วเปิดหน้าต่างใหม่** (หน้าต่างเดิมยังมองไม่เห็นโปรแกรมที่เพิ่งติดตั้ง จะขึ้นว่า "node is not recognized") จากนั้นดาวน์โหลดและรันตัวช่วย
```powershell
iwr https://raw.githubusercontent.com/MyTanuki/youtube-converter/main/helper/tonecut-helper.mjs -OutFile tonecut-helper.mjs; node tonecut-helper.mjs
```
เปิดหน้าเว็บแล้วกด **Connect helper** ค้างหน้าต่างเทอร์มินัลนี้ไว้ระหว่างใช้งาน

**ตัวเลือกคำสั่ง**
- `--port <n>` พอร์ตที่ฟัง (ค่าเริ่มต้น 9876; `0` = ให้ระบบเลือกพอร์ตว่างให้ ใช้สำหรับทดสอบเท่านั้นเพราะเว็บจะหาไม่เจอ)
- `--allow-origin <origin>` เพิ่ม origin ที่อนุญาตให้เรียกตัวช่วย ใช้ซ้ำได้หลายครั้ง เช่น `node tonecut-helper.mjs --allow-origin http://localhost:4174`
- `--yt-dlp <path>` ระบุ path ของ yt-dlp หากไม่ได้อยู่ใน PATH
- `--idle-exit <นาที>` ปิดตัวเองเมื่อไม่มีคำขอเข้ามานานเท่านี้และไม่มีงานกำลังทำ (รับทศนิยมได้ เช่น `0.5` ค่าเริ่มต้น: ปิดอยู่ ลิงก์ `tonecut:` ใช้ 120)

**เบราว์เซอร์ที่รองรับ**

| เบราว์เซอร์ | สถานะ |
|---|---|
| Chrome / Edge | ใช้ได้ ครั้งแรกที่กด Connect helper เบราว์เซอร์จะถามสิทธิ์การเข้าถึง local network / loopback ให้กด **Allow** และเมื่อหน้าเว็บเปิด helper ให้ครั้งแรก จะถามว่าเปิด ToneCut Helper ไหม ให้เลือก **Open** + **Always allow** |
| Firefox | ใช้ได้ |
| Safari | ไม่รองรับ ให้สลับไปใช้ Chrome, Edge หรือ Firefox |
| มือถือ / แท็บเล็ต | ไม่รองรับ ตัวช่วยต้องรันบนเครื่องคอมพิวเตอร์ |

**แก้ปัญหา**
- **มีคำเตือนเรื่อง JavaScript runtime** ติดตั้ง Node.js 22 ขึ้นไป (ตัวช่วยจะส่ง Node ให้ yt-dlp ใช้อัตโนมัติ) หรือติดตั้ง [Deno](https://deno.com)
- **ไม่พบ yt-dlp** (`helper-ytdlp`) รัน `yt-dlp --version` ใน PowerShell เพื่อตรวจ หากไม่พบให้ติดตั้งตามขั้นตอนด้านบน หรือระบุ path ด้วย `--yt-dlp`
- **เว็บหาตัวช่วยไม่เจอ** ถ้ายังไม่เคยดับเบิลคลิก `ToneCut-Helper.cmd` ให้ดาวน์โหลดและดับเบิลคลิกครั้งหนึ่งก่อน ถ้าเคยแล้ว ให้กด Connect helper (หรือ Start helper) อีกครั้ง และเลือก **Open** / **Always allow** เมื่อเบราว์เซอร์ถาม หรือตรวจว่าหน้าต่างของ `ToneCut-Helper.cmd` (หรือเทอร์มินัลที่รัน `node tonecut-helper.mjs`) ยังเปิดอยู่ และพอร์ต 9876 ไม่ถูกโปรแกรมอื่นใช้ ถ้าเคยกด Block ให้รีเซ็ตสิทธิ์ของไซต์ในไอคอนแม่กุญแจ
- **ถูกบล็อกสิทธิ์ local network** (`helper-blocked`) เปิดการตั้งค่าสิทธิ์ของไซต์ (ไอคอนแม่กุญแจบนแถบที่อยู่) แล้วเปลี่ยนเป็น Allow หรือรีเซ็ตสิทธิ์ของไซต์ แล้วลองใหม่
- **ไฟล์ใหญ่เกินไป** (`too-large`) ตัวช่วยจำกัดขนาดไฟล์ไว้ที่ 500 MB

**ความปลอดภัย**
- ฟังเฉพาะ `127.0.0.1` ไม่เปิดให้เครื่องอื่นในเครือข่ายเข้าถึง
- ตรวจ Host header และ Origin ป้องกันเว็บอื่นเรียกตัวช่วยจากเบราว์เซอร์ของคุณ (ค่าเริ่มต้นอนุญาตเฉพาะ origin ของ ToneCut และ localhost สำหรับ dev)
- อนุญาตเฉพาะลิงก์ http/https ของแพลตฟอร์มที่รองรับ ไม่อนุญาต URL ภายในเครือข่าย
- รันทีละงาน มี timeout 10 นาที ไฟล์ชั่วคราวถูกลบเมื่อหมดอายุ 5 นาที หรือทันทีเมื่อหยุดตัวช่วย
- ลิงก์ `tonecut:` ที่ใช้เปิด helper ไม่รับข้อมูลจากลิงก์: คำสั่งที่ลงทะเบียนไว้ไม่มี `%1` และไม่ส่งสิ่งใดต่อให้ helper
- ไม่ใช้คุกกี้จากเบราว์เซอร์ และ ToneCut ไม่เห็นลิงก์ที่คุณส่ง

**ข้อความทางกฎหมาย**
- ใช้กับเนื้อหาที่คุณเป็นเจ้าของหรือได้รับอนุญาตเท่านั้น การดาวน์โหลดจาก YouTube อาจขัดกับข้อกำหนดการใช้งานของแพลตฟอร์ม
- ตัวช่วยรัน yt-dlp บนเครื่องของคุณเอง ToneCut ไม่เห็นลิงก์ที่คุณส่ง
- โปรเจกต์นี้ไม่ได้แจกจ่าย yt-dlp ซ้ำ: เป็นตัวที่คุณติดตั้งเอง หรือ (เมื่อใช้ `ToneCut-Helper.cmd`) ดาวน์โหลดมายังเครื่องคุณโดยตรงจากรุ่นทางการของ yt-dlp พร้อมตรวจ checksum ตัวช่วยไม่ใช้คุกกี้และไม่ถอด DRM

### ทางเลือก: ตั้ง cobalt เอง
- ตั้งค่า [cobalt](https://github.com/imputnet/cobalt) เองด้วย Docker แล้วกรอก URL ในหน้า Settings
  - ตั้ง `CORS_WILDCARD=1` (ค่าเริ่มต้น) หรือ `CORS_WILDCARD=0` พร้อม `CORS_URL=https://<owner>.github.io`
  - หากตั้ง API key ให้กรอกในหน้า Settings ด้วย
- cobalt สาธารณะจะใช้กับเว็บแบบ static นี้ไม่ได้

## วิธีตั้งเป็นริงโทน
- **iPhone:** ใช้ GarageBand หรือ Finder (macOS) / iTunes (Windows) เพื่อซิงก์ไฟล์ .m4r ไปยังเครื่อง
- **Android:** การตั้งค่า → เสียง → ริงโทน แล้วเลือกไฟล์ที่ดาวน์โหลดมา

## การพัฒนาในเครื่อง
```bash
npm i            # ติดตั้ง dependencies
npm run dev      # เปิด dev server
npm test         # รัน unit tests (node:test)
```
- ทดสอบ engine ด้วย `http://localhost:5173/?selftest=1`
- สร้างไฟล์ทดสอบ: `npm run fixtures` (จะสร้าง `.mp4` เพิ่มเมื่อมี `ffmpeg` ในระบบ)
- ทดสอบ build แบบ subpath: `npm run build && npm run serve:subpath` แล้วเปิด `http://localhost:4174/youtube-converter/`

## การ deploy
ทุก push ไปยัง `main` จะรันเทส, build และ deploy ไปยัง GitHub Pages ผ่าน GitHub Actions (`.github/workflows/deploy.yml`) ตั้งค่า Pages ให้ใช้ **GitHub Actions** เป็น source

## ข้อจำกัดความรับผิดชอบ
ใช้กับเนื้อหาที่คุณเป็นเจ้าของหรือได้รับอนุญาตเท่านั้น การดาวน์โหลดจาก YouTube อาจขัดกับข้อกำหนดการใช้งานของแพลตฟอร์ม

## ลิขสิทธิ์และเครดิต
- MIT License
- ffmpeg.wasm, cobalt, IBM Plex Sans Thai

---

# ToneCut — Video/audio to audio & ringtone converter

![ToneCut screenshot](docs/screenshot-placeholder.png)

> Screenshot not added yet (placeholder).

**Live site:** `https://<owner>.github.io/youtube-converter/`

## Features
- Upload a video or audio file, or paste a direct media link
- Trim with a waveform selector, plus fade in / fade out
- One-click iPhone (M4R) and Android ringtone presets
- Formats: MP3, M4A, M4R, WAV, OGG, FLAC, Opus
- Thai / English interface, light / dark theme
- Processed on your device; your files are never uploaded to ToneCut's servers

## How it works
ToneCut runs [ffmpeg.wasm](https://github.com/ffmpegwasm/ffmpeg.wasm) (single-thread) in the browser. The first load downloads an engine of about 31 MB, which is then cached for later visits.

## Privacy
- Files are converted entirely in your browser and are not sent to any ToneCut server.
- Platform links (YouTube, TikTok, etc.) need a cobalt backend you configure yourself, which receives the link you submit.

## Platform links and local helper
A static site like this one cannot fetch YouTube media itself, and the public cobalt API (api.cobalt.tools) requires a Turnstile JWT, so it does not work here. The recommended option is to run the **local helper** on your own computer. You can also self-host cobalt instead (see the last heading).
- With no backend configured (the default), platform links show a card asking you to install the helper, set up a server, or upload the file instead.

### Local helper (desktop)
The helper is a single-file Node.js script with no dependencies. It runs on your computer, calls yt-dlp, and speaks the same protocol as the cobalt backend this site uses. The web app detects it automatically at `http://127.0.0.1:9876/`.

**Easiest way (Windows): no PowerShell needed**
1. Click **Download ToneCut Helper** in the web app (you get `ToneCut-Helper.cmd`).
2. Double-click the file. If Windows says **"Windows protected your PC"** (SmartScreen), click **More info**, then **Run anyway**. If your browser asks while downloading, choose Keep. The first run downloads about 50 MB (a portable Node.js and yt-dlp), verifies each file's SHA-256 checksum, then starts the helper.
3. Come back to the web app and click **Connect helper**. Keep the black window open while you use it; close it or press Ctrl+C to stop.

The file installs everything only inside `%LOCALAPPDATA%\ToneCut`. Nothing is installed system-wide, no administrator rights are needed, and it does not use winget or PowerShell. Each start refreshes the helper script, and yt-dlp is updated when its file is more than 3 days old. The file is plain text, so you can read it in Notepad.

**One-time setup, then the page starts the helper by itself**
- On the first double-click the file copies itself to `%LOCALAPPDATA%\ToneCut\ToneCut-Helper.cmd` and registers a `tonecut:` link type for the current Windows user only (it writes to HKCU, no administrator rights).
- Next time, when the helper is not running, the web app starts it for you when you click **Connect helper** (or **Start helper**). Your browser asks once whether this page may open ToneCut Helper: choose **Open** and tick **Always allow**. It will not ask again.
- A helper started this way runs in a window that is **minimized to the taskbar**, so you can always see it and close it. It **exits by itself after 2 idle hours** (no requests and no job running); the page starts it again when needed.
- The `tonecut:` launcher **ignores any data in the link**. It only runs the copied file with the word `background`, so no website can pass anything into the command.
- **To uninstall**, open Command Prompt and run `"%LOCALAPPDATA%\ToneCut\ToneCut-Helper.cmd" uninstall`. It removes the `tonecut:` link type from the registry and prints the folder to delete (it does not delete files). Then close any helper window and delete the `%LOCALAPPDATA%\ToneCut` folder yourself.

**For developers / macOS / Linux: run it with your own Node and yt-dlp**

Requirements: Node.js 22 or newer, and yt-dlp (version 2025.11.12 or newer recommended).

Install (Windows PowerShell)
```powershell
winget install -e --id OpenJS.NodeJS.LTS
winget install -e --id yt-dlp.yt-dlp
```
Alternatively, install yt-dlp with `py -m pip install -U "yt-dlp[default]"` instead of the second winget command.

**Close this PowerShell window and open a new one.** The old window does not see the newly installed programs yet (you would get "node is not recognized"). Then download and run the helper:
```powershell
iwr https://raw.githubusercontent.com/MyTanuki/youtube-converter/main/helper/tonecut-helper.mjs -OutFile tonecut-helper.mjs; node tonecut-helper.mjs
```
Open the web app and click **Connect helper**. Keep this terminal window open while you use it.

**Options**
- `--port <n>` port to listen on (default 9876; `0` picks a free port, for testing only because the web app will not find it)
- `--allow-origin <origin>` allow an extra origin to call the helper; repeatable, e.g. `node tonecut-helper.mjs --allow-origin http://localhost:4174`
- `--yt-dlp <path>` path to yt-dlp if it is not on your PATH
- `--idle-exit <minutes>` exit by itself after this long without any request while no job is running (decimals allowed, e.g. `0.5`; default: off; the `tonecut:` launcher uses 120)

**Browser support**

| Browser | Status |
|---|---|
| Chrome / Edge | Supported. The first time you click Connect helper, the browser asks for local network / loopback access. Click **Allow**. The first time the page starts the helper for you, it also asks whether to open ToneCut Helper: choose **Open** and **Always allow**. |
| Firefox | Supported |
| Safari | Not supported. Use Chrome, Edge, or Firefox instead. |
| Mobile / tablet | Not supported. The helper must run on a computer. |

**Troubleshooting**
- **JavaScript runtime warning** Install Node.js 22 or newer (the helper passes Node to yt-dlp automatically), or install [Deno](https://deno.com).
- **yt-dlp not found** (`helper-ytdlp`) Run `yt-dlp --version` in PowerShell. If it fails, install yt-dlp as shown above, or point to it with `--yt-dlp`.
- **Helper not detected** If you have never double-clicked `ToneCut-Helper.cmd`, download it and run it once. Otherwise click Connect helper (or Start helper) again and choose **Open** / **Always allow** when the browser asks; if you once chose Block, reset the site permission from the padlock icon. Also check that the `ToneCut-Helper.cmd` window (or the terminal running `node tonecut-helper.mjs`) is still open and that nothing else is using port 9876.
- **Local network access blocked** (`helper-blocked`) Open the site settings from the padlock icon in the address bar, set local network access to Allow (or reset the site permission), then try again.
- **File too large** (`too-large`) The helper limits downloads to 500 MB.

**Security**
- Listens on `127.0.0.1` only, so other computers on your network cannot reach it.
- Checks the Host header and the Origin, so other websites cannot call the helper from your browser. By default only the ToneCut origins and localhost dev ports are allowed.
- Accepts only http/https links from supported platforms, and does not allow URLs that point at your local network.
- Runs one job at a time with a 10-minute timeout. Temporary files are deleted after 5 minutes, or immediately when the helper stops.
- The `tonecut:` launcher takes no data from the link: the registered command has no `%1` and forwards nothing to the helper.
- Does not use cookies from your browser, and ToneCut never sees the links you submit.

**Legal**
- Use only with content you own or have permission to download. Downloading from YouTube may violate YouTube's Terms of Service.
- The helper runs yt-dlp on your own computer. ToneCut never sees your links.
- yt-dlp is not redistributed by this project: it is either your own installation, or (with `ToneCut-Helper.cmd`) downloaded on your computer straight from the official yt-dlp release and checksum-verified. The helper does not use cookies and does not circumvent DRM.

### Alternative: self-host cobalt
- Self-host [cobalt](https://github.com/imputnet/cobalt) with Docker, then enter its URL in Settings.
  - Use `CORS_WILDCARD=1` (default), or `CORS_WILDCARD=0` with `CORS_URL=https://<owner>.github.io`.
  - If you set an API key, enter it in Settings too.
- A public cobalt instance will not work from this static site.

## Ringtone how-to
- **iPhone:** use GarageBand, or Finder (macOS) / iTunes (Windows), to sync the .m4r file to your phone.
- **Android:** Settings → Sound → Ringtone, then choose the downloaded file.

## Local development
```bash
npm i            # install dependencies
npm run dev      # start the dev server
npm test         # run unit tests (node:test)
```
- Check the engine at `http://localhost:5173/?selftest=1`.
- Generate fixtures with `npm run fixtures` (adds an `.mp4` when `ffmpeg` is on PATH).
- Test the subpath build with `npm run build && npm run serve:subpath`, then open `http://localhost:4174/youtube-converter/`.

## Deployment
Every push to `main` runs tests, builds, and deploys to GitHub Pages through GitHub Actions (`.github/workflows/deploy.yml`). Set Pages to use **GitHub Actions** as its source.

## Legal disclaimer
Use this tool only with content you own or have permission to use. Downloading from YouTube may violate the platform's terms of service.

## License and credits
- MIT License
- ffmpeg.wasm, cobalt, IBM Plex Sans Thai
