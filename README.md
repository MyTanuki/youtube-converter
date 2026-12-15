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

## ลิงก์แพลตฟอร์มและ cobalt backend
- ค่าเริ่มต้นไม่มี backend ลิงก์แพลตฟอร์มจะแสดงคำแนะนำให้ตั้งค่า server หรืออัปโหลดไฟล์แทน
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

## Platform links and cobalt backend
- With no backend configured (the default), platform links show a card asking you to set up a server or upload the file instead.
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
