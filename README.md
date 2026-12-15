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
- แอป Android (ไฟล์ APK) ติดตั้งเองจาก GitHub Releases ดูหัวข้อ "แอป Android"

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

## แอป Android
ToneCut มีแอป Android (ไฟล์ APK) ที่ทำงานเหมือนเว็บ แต่อยู่ในเครื่องและใช้ได้แม้ออฟไลน์ ตัดเสียง แปลงไฟล์ และตั้งเป็นริงโทนได้บนมือถือ นอกจากนี้ยังดึงเสียงจากลิงก์ YouTube และแพลตฟอร์มอื่นได้เองบนเครื่อง โดยไม่ต้องมีตัวช่วยหรือเซิร์ฟเวอร์ (ใช้ yt-dlp ที่อยู่ในแอป) หน้าจอออกแบบใหม่สำหรับมือถือ ใช้ไอคอนแทนเมนู ไฟล์ถูกประมวลผลบนเครื่อง ไม่อัปโหลดไปไหน

แอปนี้แจกเป็น APK ผ่าน GitHub Releases เท่านั้น (**ไม่อยู่ใน Google Play**) ต้องติดตั้งเอง

### ติดตั้ง
1. บนมือถือ เปิด `https://github.com/MyTanuki/youtube-converter/releases/latest` แล้วดาวน์โหลด `ToneCut-<เวอร์ชัน>-arm64-v8a.apk` (มือถือส่วนใหญ่ตั้งแต่ราวปี 2018 ใช้ตัวนี้ มือถือ 32 บิตรุ่นเก่ามากใช้ `armeabi-v7a`) และ `SHA256SUMS.txt`
2. แตะไฟล์ APK ถ้า Android ขึ้นว่าไม่อนุญาตให้ติดตั้งจากแหล่งนี้ ให้แตะ **การตั้งค่า** แล้วเปิด **อนุญาตจากแหล่งนี้** ให้เบราว์เซอร์หรือตัวจัดการไฟล์ที่คุณใช้ดาวน์โหลด (ปิดอีกครั้งหลังติดตั้งได้)
3. ถ้ามีข้อความว่านักพัฒนายังไม่ได้ยืนยันตัวตน: Google เริ่มบังคับให้ลงทะเบียนนักพัฒนาในไทยตั้งแต่ 2026-09-30 แอปที่ไม่ได้ลงทะเบียนยังติดตั้งได้ด้วย **"advanced flow"** ของ Google (ขั้นตอนสำหรับผู้ใช้ขั้นสูง ทำตามที่เครื่องแจ้ง อาจมีช่วงรอ) หรือติดตั้งผ่าน **adb** จากคอมพิวเตอร์ (เปิด USB debugging แล้วรัน `adb install -r ToneCut-<เวอร์ชัน>-arm64-v8a.apk`) **รายละเอียดนี้เปลี่ยนได้ ให้ตรวจเอกสารของ Google ฉบับปัจจุบัน** (ดู `docs/ANDROID-RELEASE.md`)
4. กด **ติดตั้ง** แล้วเปิดแอป

**ตรวจไฟล์ก่อนติดตั้ง (SHA-256):** เทียบค่าแฮชของ APK กับ `SHA256SUMS.txt` บนหน้า Release ใน Windows ใช้ `certutil -hashfile ToneCut-<เวอร์ชัน>-arm64-v8a.apk SHA256` (หรือ PowerShell `Get-FileHash`) ใน Linux/macOS ใช้ `sha256sum` หรือ `shasum -a 256` ค่าต้องตรงกัน หน้า Release ยังแสดงลายนิ้วมือใบรับรอง SHA-256 ของคีย์ที่ใช้เซ็นด้วย

### อัปเดต
ดาวน์โหลด APK เวอร์ชันใหม่แล้วติดตั้งทับของเดิม ได้โดยไม่ต้องถอนการติดตั้ง (เซ็นด้วยคีย์เดิมเสมอ) ถ้าติดตั้งทับไม่ได้ แปลว่าไฟล์ไม่ได้เซ็นด้วยคีย์เดียวกัน อย่าติดตั้ง

### ใช้งานครั้งแรก
- **ลิงก์ YouTube:** เอนจินดาวน์โหลด (yt-dlp) ในแอปอาจเก่ากว่าที่ YouTube รองรับ ครั้งแรกให้เปิด **การตั้งค่า (ไอคอนเฟือง) → เอนจินดาวน์โหลด → อัปเดต (Update engine)** ต้องต่ออินเทอร์เน็ต แอปจะดาวน์โหลด yt-dlp รุ่นเสถียรจาก GitHub ของ yt-dlp เฉพาะเมื่อคุณกดเท่านั้น ถ้าลิงก์ YouTube ดึงไม่ได้ในภายหลัง ให้ลองอัปเดตเอนจินอีกครั้ง (ชื่อปุ่มบนหน้าจออาจต่างจากนี้เล็กน้อย)
- **แชร์จากแอป YouTube:** ในแอป YouTube กด **แชร์** แล้วเลือก **ToneCut** (อาจอยู่ใน "เพิ่มเติม") แอปจะเปิดและเริ่มโหลดลิงก์ให้เอง แชร์ไฟล์เสียงหรือวิดีโอจากแอป Files/แกลเลอรีมาที่ ToneCut ได้เช่นกัน
- **ไฟล์ในเครื่อง:** แตะ **ไฟล์** แล้วเลือกไฟล์เสียงหรือวิดีโอ
- ตัดช่วงด้วย waveform เลือกการใช้งาน (ริงโทน iPhone, ริงโทน Android, เสียงแจ้งเตือน, นาฬิกาปลุก, เพลงเต็ม) แล้วกด **แปลง**

### ไฟล์ถูกบันทึกที่ไหน
เมื่อกด **บันทึก** แอปเก็บเข้าคลังสื่อของระบบ จึงมองเห็นในแอปเพลงและในตัวเลือกเสียงของระบบ

| ประเภท | โฟลเดอร์ |
|---|---|
| ริงโทน (iPhone M4R / Android) | `Ringtones` |
| เสียงแจ้งเตือน | `Notifications` |
| นาฬิกาปลุก | `Alarms` |
| เพลงเต็ม / อื่น ๆ | `Music/ToneCut` |

ตั้งเป็นริงโทนในเครื่อง: การตั้งค่า → เสียง → ริงโทน แล้วเลือกไฟล์ (หรือใช้ปุ่ม **ตั้งเป็น...** ในแอป เมื่อมี ซึ่งต้องอนุญาต "แก้ไขการตั้งค่าระบบ" ครั้งหนึ่ง และบางยี่ห้อ/เครื่องสองซิมต้องตั้งเพิ่มเองในการตั้งค่าเสียง)

### ถอนการติดตั้ง
การตั้งค่า → แอป → ToneCut → ถอนการติดตั้ง โดยปกติไฟล์ที่บันทึกไว้ในโฟลเดอร์ข้างต้นยังอยู่ในเครื่อง ลบเองได้ในแอป Files

### ขนาดไฟล์ APK
| ไฟล์ | ขนาด |
|---|---|
| `arm64-v8a` | วัดใน CI (ดู Job summary ของ workflow และหน้า Release) |
| `armeabi-v7a` | วัดใน CI (ดู Job summary ของ workflow และหน้า Release) |

(ประมาณการก่อนวัดจริง ราว 30-34 MB ต่อไฟล์ เมื่อวัดแล้วจะมาแทนที่ในตารางนี้)

### ข้อควรทราบทางกฎหมาย
- ใช้กับเนื้อหาที่คุณเป็นเจ้าของหรือได้รับอนุญาตเท่านั้น การดาวน์โหลดจาก YouTube อาจขัดกับข้อกำหนดการใช้งานของ YouTube
- แอปนี้ **ไม่ได้แจกจ่ายผ่าน Google Play** เพราะ Play ไม่ยอมรับแอปดาวน์โหลด YouTube ติดตั้งเองโดยรับความเสี่ยงของคุณเอง
- yt-dlp ที่อยู่ในแอปทำงานบนเครื่องคุณ ไม่ผ่านเซิร์ฟเวอร์ของ ToneCut และไม่ถอด DRM

### สำหรับผู้ดูแล / นักพัฒนา
- สร้าง APK ด้วย GitHub Actions เท่านั้น (`.github/workflows/android.yml`) บนเครื่องนี้ไม่ต้องมี Android SDK push tag `v*` เพื่อออก release วิธีสร้างคีย์เซ็นแอปและออก release ดู [`docs/ANDROID-RELEASE.md`](docs/ANDROID-RELEASE.md)
- รายการทดสอบบนมือถือจริง: [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md)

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
- Android app (APK) installed from GitHub Releases, see the "Android app" section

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

## Android app
ToneCut has an Android app (an APK file) that works like the website but lives on your phone and works offline. You can trim audio, convert it and set it as a ringtone. It can also fetch audio from YouTube and other platform links by itself, with no helper or server (it ships yt-dlp inside the app). The screens are redesigned for phones, with icons instead of menus. Files are processed on your device and not uploaded anywhere.

The app is distributed as an APK on GitHub Releases only (**not on Google Play**), so you install it yourself.

### Install
1. On your phone open `https://github.com/MyTanuki/youtube-converter/releases/latest` and download `ToneCut-<version>-arm64-v8a.apk` (most phones since about 2018; very old 32-bit phones use `armeabi-v7a`) and `SHA256SUMS.txt`.
2. Tap the APK. If Android says installing from this source is not allowed, tap **Settings** and turn on **Allow from this source** for the browser or file manager you used to download it (you can turn it off again afterwards).
3. If you see a message that the developer is not verified: Google began requiring developer registration in Thailand on 2026-09-30. Apps that are not registered can still be installed with Google's **"advanced flow"** (a path for power users; follow what the phone shows, a waiting period may apply) or with **adb** from a computer (turn on USB debugging, then run `adb install -r ToneCut-<version>-arm64-v8a.apk`). **These rules can change, so check Google's current documentation** (see `docs/ANDROID-RELEASE.md`).
4. Tap **Install**, then open the app.

**Verify the download (SHA-256):** compare the hash of the APK with `SHA256SUMS.txt` on the Release page. On Windows use `certutil -hashfile ToneCut-<version>-arm64-v8a.apk SHA256` (or PowerShell `Get-FileHash`); on Linux/macOS use `sha256sum` or `shasum -a 256`. The values must match. The Release page also shows the SHA-256 fingerprint of the signing certificate.

### Update
Download the newer APK and install it over the old one. You do not need to uninstall (releases are always signed with the same key). If it will not install over the old app, the file was not signed with the same key: do not install it.

### First run
- **YouTube links:** the downloader engine (yt-dlp) bundled in the app may be older than what YouTube currently accepts. On first use open **Settings (gear icon), then the download engine row, then Update engine**. This needs internet. The app downloads the stable yt-dlp release from yt-dlp's GitHub only when you tap the button. If YouTube links stop working later, update the engine again (the on-screen label may differ slightly).
- **Share from the YouTube app:** in YouTube tap **Share** and pick **ToneCut** (it may be under "More"). The app opens and starts loading the link. You can also share an audio or video file from Files or Gallery to ToneCut.
- **Local file:** tap **File** and pick an audio or video file.
- Trim with the waveform, choose what it is for (iPhone ringtone, Android ringtone, notification, alarm, full song), then tap **Convert**.

### Where files are saved
When you tap **Save**, the app adds the file to the system media library, so it shows up in music apps and in the system sound pickers.

| Kind | Folder |
|---|---|
| Ringtones (iPhone M4R / Android) | `Ringtones` |
| Notification sounds | `Notifications` |
| Alarms | `Alarms` |
| Full song / other | `Music/ToneCut` |

To use a clip as your ringtone: Settings, Sound, Ringtone, then choose it (or use the in-app **Set as...** button when available; it needs the "Modify system settings" permission once, and some brands or dual-SIM phones need a manual step in their sound settings).

### Uninstall
Settings, Apps, ToneCut, Uninstall. Files you saved to the folders above normally stay on the phone; delete them in the Files app if you want.

### APK size
| File | Size |
|---|---|
| `arm64-v8a` | measured in CI (see the workflow's job summary and the Release page) |
| `armeabi-v7a` | measured in CI (see the workflow's job summary and the Release page) |

(Pre-measurement estimate: about 30-34 MB per file. Real numbers will replace this table.)

### Legal
- Use only with content you own or have permission to use. Downloading from YouTube may violate YouTube's Terms of Service.
- The app is **not distributed on Google Play**, because Play does not accept YouTube downloaders. Install it at your own risk.
- The bundled yt-dlp runs on your phone, not through any ToneCut server, and does not circumvent DRM.

### For maintainers and developers
- APKs are built only by GitHub Actions (`.github/workflows/android.yml`); no Android SDK is needed on your machine. Push a `v*` tag to cut a release. For creating the signing key and cutting a release see [`docs/ANDROID-RELEASE.md`](docs/ANDROID-RELEASE.md).
- Real-device test checklist: [`docs/DEVICE-TEST.md`](docs/DEVICE-TEST.md)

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
