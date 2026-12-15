# ToneCut Android: signing key and releases / คีย์เซ็นแอปและการออก release

Audience: the maintainer. Thai first, English second. / สำหรับผู้ดูแลโปรเจกต์ ภาษาไทยก่อน อังกฤษตามหลัง

Workflow file: `.github/workflows/android.yml`. Repo: `MyTanuki/youtube-converter`. Package name (appId): `io.github.mytanuki.tonecut` (เปลี่ยนไม่ได้อีกหลังมีคนติดตั้งแล้ว).

---

# ภาษาไทย

## 1. ภาพรวม
- GitHub Actions สร้าง APK ให้เอง เครื่องนี้ไม่ต้องมี Android SDK
- APK ที่แจกต้อง **เซ็นด้วยคีย์ของคุณ (release keystore)** คีย์สร้างครั้งเดียว เก็บไว้ตลอดอายุแอป เพราะการอัปเดตทับของเดิมต้องเซ็นด้วยคีย์เดิมเท่านั้น
- ไม่มี keystore ใน repo (`.gitignore` กัน `*.jks`, `*.keystore` ไว้แล้ว) workflow อ่านคีย์จาก GitHub Secrets 4 ตัว
- ถ้าไม่มี secrets (fork, pull request) workflow จะสร้าง APK เซ็นด้วย debug key เป็น artifact ให้ทดลองเท่านั้น และ **ไม่สร้าง Release**

## 2. สร้าง keystore (ทำครั้งเดียว)

ต้องใช้ `keytool` จาก JDK 21 บนเครื่องของคุณเอง (ไม่เกี่ยวกับ CI) เลือกอย่างใดอย่างหนึ่ง
- **ติดตั้ง JDK 21 (Temurin)** เช่น `winget install EclipseAdoptium.Temurin.21.JDK` แล้วเปิด terminal ใหม่
- **ไม่ติดตั้งอะไรลงเครื่อง (Docker):** `docker run --rm -it -v "${PWD}:/work" -w /work eclipse-temurin:21-jdk keytool ...` (ใช้คำสั่ง keytool ด้านล่างต่อท้ายคำว่า `keytool`) ไฟล์ `.jks` จะอยู่ในโฟลเดอร์ปัจจุบัน
- หรือแตก Temurin 21 แบบ zip ไว้ที่ใดก็ได้แล้วเรียก `bin\keytool.exe` ตรง ๆ

คำสั่ง (รันในโฟลเดอร์ที่ **ไม่ใช่** โฟลเดอร์ของ repo เพื่อไม่ให้เผลอ commit):
```
keytool -genkeypair -v -keystore tonecut-release.jks -alias tonecut -keyalg RSA -keysize 4096 -validity 10000
```
- keytool จะถามรหัสผ่านและข้อมูลชื่อ (ใส่อะไรก็ได้ แต่จำไว้) ใช้รหัสผ่านยาวและสุ่ม เก็บใน password manager
- JDK 21 สร้างไฟล์ชนิด **PKCS12** โดยค่าเริ่มต้น ซึ่ง **รหัสผ่านของ key เท่ากับรหัสผ่านของ keystore เสมอ** ดังนั้นใส่ค่าเดียวกันทั้ง `ANDROID_KEYSTORE_PASSWORD` และ `ANDROID_KEY_PASSWORD` (ถ้า keytool ถามว่าจะใช้รหัสเดียวกันไหม ให้กด Enter)
- ค่า alias คือ `tonecut` (ตรงกับ `ANDROID_KEY_ALIAS`)

ตรวจไฟล์: `keytool -list -v -keystore tonecut-release.jks -alias tonecut` (จะถามรหัสผ่าน)

> เหตุผลที่ไม่มี workflow "สร้างคีย์บน GitHub ให้": ไฟล์คีย์ต้องออกมาจาก runner ทางใดทางหนึ่ง ถ้าเป็น artifact ใน repo สาธารณะ ใครที่ล็อกอิน GitHub ก็ดาวน์โหลดได้ และคีย์ต้องมีสำเนาออฟไลน์ของคุณเองอยู่แล้ว จึงให้สร้างบนเครื่องคุณจะปลอดภัยกว่า

## 3. แปลงเป็น base64 และใส่ secrets

Secrets ทั้ง 4 ตัว (Settings → Secrets and variables → Actions → New repository secret):

| ชื่อ | ค่า |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | เนื้อไฟล์ `tonecut-release.jks` แบบ base64 (บรรทัดเดียว) |
| `ANDROID_KEYSTORE_PASSWORD` | รหัสผ่าน keystore |
| `ANDROID_KEY_ALIAS` | `tonecut` |
| `ANDROID_KEY_PASSWORD` | รหัสผ่าน key (PKCS12 = เท่ากับรหัสผ่าน keystore) |

**PowerShell** (คัดลอก base64 ไปที่ clipboard):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("tonecut-release.jks")) | Set-Clipboard
```
**bash** (Linux / Git Bash; บน macOS ใช้ `base64 -i tonecut-release.jks`):
```bash
base64 -w0 tonecut-release.jks
```

**ใส่ผ่านหน้าเว็บ:** วาง base64 ในช่อง Secret ของ `ANDROID_KEYSTORE_BASE64`

**ใส่ผ่าน `gh`** (GitHub CLI ล็อกอินแล้ว; คำสั่งที่ถามรหัสผ่านจะไม่โชว์ค่าและไม่ติด history):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("tonecut-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEYSTORE_PASSWORD --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEY_ALIAS --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEY_PASSWORD --repo MyTanuki/youtube-converter
gh secret list --repo MyTanuki/youtube-converter
```
(ใน bash ใช้ `base64 -w0 tonecut-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --repo MyTanuki/youtube-converter` ได้เหมือนกัน) workflow ตัดช่องว่างและขึ้นบรรทัดใหม่ท้ายสตริงให้เอง

หลังใส่แล้ว ล้าง clipboard และลบไฟล์ base64 ชั่วคราวถ้าเคยบันทึกไว้ อย่าวาง secrets ลงในแชท issue หรือไฟล์ใน repo

## 4. สำรองคีย์ (สำคัญมาก)
- เก็บ `tonecut-release.jks` **อย่างน้อย 2 สำเนา** ที่ออฟไลน์/เข้ารหัส (เช่น USB ที่เข้ารหัส + password manager ที่รองรับไฟล์แนบ) แยกจากรหัสผ่าน
- **ห้าม commit** ห้ามส่งทางอีเมล/แชท ห้ามอัปโหลดเป็น artifact
- ถ้าคีย์หาย: ผู้ใช้เดิมอัปเดตทับไม่ได้ ต้อง **ถอนการติดตั้งก่อน** (ข้อมูลในแอปหาย) แล้วติดตั้ง APK ที่เซ็นด้วยคีย์ใหม่
- ถ้าคีย์รั่ว: ถือว่าผู้อื่นเซ็นแอปปลอมในนามคุณได้ เปลี่ยน secrets ทันที และแจ้งผู้ใช้ให้ติดตั้งใหม่ด้วยคีย์ใหม่
- คีย์ `-validity 10000` วัน (ราว 27 ปี) พอใช้ตลอดอายุแอป

## 5. ออก release
1. แก้เลขเวอร์ชันใน `package.json` เพียงที่เดียว (`versionName` = ค่านี้ และ `versionCode = major*10000 + minor*100 + patch`) เช่น
   ```
   npm version 0.2.0 --no-git-tag-version
   ```
   (minor และ patch ต้องน้อยกว่า 100 และเลขต้องเพิ่มขึ้นเสมอ Android ไม่ยอมให้ติดตั้งทับด้วย versionCode ที่ต่ำกว่า)
2. commit และ push ขึ้น `main`
3. สร้าง tag ตรงกับเวอร์ชันและ push:
   ```
   git tag v0.2.0
   git push origin v0.2.0
   ```
   ถ้า tag ไม่ตรงกับ `package.json` (`vX.Y.Z` ต้องเท่ากับ `version`) workflow จะหยุดพร้อมข้อความผิดพลาด
4. ดูผลที่แท็บ Actions → "Android APK" เมื่อเสร็จจะมี GitHub Release ใหม่

**ลองบิลด์โดยไม่ออก release:** Actions → Android APK → Run workflow (workflow_dispatch) จะได้ APK ที่เซ็นด้วยคีย์จริงเป็น artifact (ถ้ามี secrets) แต่ไม่สร้าง Release ติ๊ก `run_smoke` ถ้าต้องการรัน emulator ด้วย

## 6. workflow สร้างอะไรให้
- ทุก run: ทดสอบเว็บ (`npm test`), `npm run build:app`, `./gradlew testReleaseUnitTest assembleRelease`, ตรวจ APK ด้วย `apksigner verify --print-certs` และ `aapt2 dump badging` (package, minSdk 26, targetSdk 37, versionCode, ไม่ debuggable), พิมพ์ขนาดไฟล์ลง Job summary
- Artifacts: `ToneCut-<ver>-apks` (arm64-v8a, armeabi-v7a, `SHA256SUMS.txt`), `ToneCut-<ver>-x86_64-emulator` (สำหรับ smoke test เท่านั้น ไม่ปล่อยให้ผู้ใช้), mapping ของ R8
- เฉพาะ tag `v*` ที่เซ็นด้วยคีย์จริง: Release มี `ToneCut-<ver>-arm64-v8a.apk`, `ToneCut-<ver>-armeabi-v7a.apk`, `SHA256SUMS.txt` และ release notes อัตโนมัติ (มีลายนิ้วมือใบรับรอง SHA-256 ของคีย์ให้ผู้ใช้ตรวจ)
- PR: สร้างแค่ APK เซ็นด้วย debug key (ไฟล์ชื่อลงท้าย `-debugkey`) ไม่แตะ secrets
- Smoke test (ทางเลือก): ติดป้าย `emulator-smoke` บน PR หรือเลือก `run_smoke` ตอน dispatch

## 7. การติดตั้งในไทยและ Google developer verification
ตามที่แผนงาน (`docs/PHASE2-PLAN.md` ข้อ 1.2, ค้นคว้า 2026-12-16) สรุปไว้: Google เริ่มบังคับให้ลงทะเบียนแอปตั้งแต่ **2026-09-30** ในบราซิล อินโดนีเซีย สิงคโปร์ และ **ไทย** และจะขยายทั่วโลกในปี 2027 แอปที่ไม่ได้ลงทะเบียนยังติดตั้งได้ด้วย **adb** หรือ **"advanced flow"** (ขั้นตอนสำหรับผู้ใช้ขั้นสูง มีจุดตรวจความปลอดภัย และมีรายงานว่ามีช่วงรอ) มีบัญชี **limited distribution** แบบฟรี (นักเรียน/ผู้ทำเป็นงานอดิเรก) แจกได้ถึง **20 เครื่อง** โดยไม่ต้องยืนยันตัวตน และผู้ที่เผยแพร่นอก Play ลงทะเบียนที่ **Android Developer Console**

**นี่เป็นข้อมูลจากการค้นคว้า ณ วันที่ในแผน ยังไม่ได้ทดสอบกับเครื่องจริง และ Google เปลี่ยนนโยบายได้ ให้ตรวจเอกสารของ Google ฉบับปัจจุบันก่อนตัดสินใจ** แหล่งที่แผนอ้าง: `android-developers.googleblog.com/2026/06/android-developer-verification.html` และ `support.google.com/android-developer-console/answer/16561738` ทางเลือกที่แผนแนะนำคือเริ่มแบบไม่ลงทะเบียน (ผู้ใช้ใช้ advanced flow หรือ adb ตาม README) แล้วค่อยลงทะเบียนเมื่อแจกวงกว้าง (D5) และให้ทดสอบข้อนี้บนเครื่องจริงตาม `docs/DEVICE-TEST.md` ข้อ 1

ติดตั้งผ่าน adb (ต่อสาย เปิด USB debugging):
```
adb install -r ToneCut-0.2.0-arm64-v8a.apk
```

## 8. แก้ปัญหา
| อาการ | สาเหตุ / วิธีแก้ |
|---|---|
| Tag แล้วล้มที่ "signing secrets are missing" | ยังไม่ได้ตั้ง secrets ครบ 4 ตัว หรือชื่อไม่ตรง (`gh secret list`) |
| "Keystore could not be opened" | รหัสผ่านหรือ alias ผิด ลอง `keytool -list -keystore tonecut-release.jks` บนเครื่องตัวเอง |
| "ANDROID_KEYSTORE_BASE64 is not valid base64" | คัดลอกไม่ครบ ลองใหม่ด้วย `gh secret set` ผ่าน pipe |
| "Tag ... does not match package.json" | แก้ `version` ใน package.json ให้ตรงกับ tag ลบ tag เดิม (`git tag -d`, `git push origin :refs/tags/vX.Y.Z`) แล้วสร้างใหม่ |
| ไม่มี Release แม้ build ผ่าน | build ไม่ได้เซ็นด้วยคีย์จริง (ไม่มี secrets) หรือไม่ได้รันจาก tag `v*` |
| ติดตั้งทับไม่ได้ ("App not installed") | เซ็นคนละคีย์ หรือ versionCode ไม่สูงกว่าเดิม |

---

# English

## 1. Overview
- GitHub Actions builds the APKs. This machine needs no Android SDK.
- Distributed APKs must be **signed with your release keystore**. Create it once and keep it for the life of the app: an update only installs over the existing app if it is signed with the same key.
- The keystore is never in the repo (`.gitignore` already blocks `*.jks`, `*.keystore`). The workflow reads it from four GitHub secrets.
- Without secrets (forks, pull requests) the workflow only builds a debug-signed APK as an artifact for testing and **does not create a Release**.

## 2. Create the keystore (once)

You need `keytool` from a JDK 21 on your own machine (nothing to do with CI). Pick one:
- **Install JDK 21 (Temurin)**, for example `winget install EclipseAdoptium.Temurin.21.JDK`, then open a new terminal.
- **Install nothing (Docker):** `docker run --rm -it -v "${PWD}:/work" -w /work eclipse-temurin:21-jdk keytool ...` (put the keytool arguments below after `keytool`). The `.jks` file lands in the current folder.
- Or unzip a Temurin 21 archive anywhere and call its `bin\keytool.exe` directly.

Command (run it **outside** the repo folder so the key cannot be committed by accident):
```
keytool -genkeypair -v -keystore tonecut-release.jks -alias tonecut -keyalg RSA -keysize 4096 -validity 10000
```
- keytool asks for a password and a name (anything, but remember it). Use a long random password and keep it in a password manager.
- JDK 21 creates **PKCS12** by default, where **the key password is always the same as the keystore password**. Put the same value in both `ANDROID_KEYSTORE_PASSWORD` and `ANDROID_KEY_PASSWORD` (if keytool asks to reuse the password, press Enter).
- The alias is `tonecut` (this is `ANDROID_KEY_ALIAS`).

Check the file: `keytool -list -v -keystore tonecut-release.jks -alias tonecut` (asks for the password).

> Why there is no "generate the key on GitHub" workflow: the key file would have to leave the runner somehow. As an artifact in a public repo it can be downloaded by any signed-in GitHub user, and you need your own offline backup anyway, so generating it on your machine is the safer design.

## 3. Base64 and the four secrets

Add them under Settings → Secrets and variables → Actions → New repository secret:

| Name | Value |
|---|---|
| `ANDROID_KEYSTORE_BASE64` | the contents of `tonecut-release.jks`, base64 on one line |
| `ANDROID_KEYSTORE_PASSWORD` | keystore password |
| `ANDROID_KEY_ALIAS` | `tonecut` |
| `ANDROID_KEY_PASSWORD` | key password (PKCS12: same as the keystore password) |

**PowerShell** (copies the base64 to the clipboard):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("tonecut-release.jks")) | Set-Clipboard
```
**bash** (Linux / Git Bash; on macOS use `base64 -i tonecut-release.jks`):
```bash
base64 -w0 tonecut-release.jks
```

**Web UI:** paste the base64 into the `ANDROID_KEYSTORE_BASE64` secret field.

**`gh` CLI** (logged in; the prompts do not echo the value and keep it out of shell history):
```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes("tonecut-release.jks")) | gh secret set ANDROID_KEYSTORE_BASE64 --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEYSTORE_PASSWORD --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEY_ALIAS --repo MyTanuki/youtube-converter
gh secret set ANDROID_KEY_PASSWORD --repo MyTanuki/youtube-converter
gh secret list --repo MyTanuki/youtube-converter
```
(In bash: `base64 -w0 tonecut-release.jks | gh secret set ANDROID_KEYSTORE_BASE64 --repo MyTanuki/youtube-converter`.) The workflow strips spaces and trailing newlines itself.

Afterwards clear the clipboard and delete any temporary base64 file. Never paste secrets into chat, issues or repo files.

## 4. Back up the key (very important)
- Keep `tonecut-release.jks` in **at least two offline or encrypted copies** (for example an encrypted USB stick plus a password manager that stores attachments), separate from the passwords.
- **Never commit it**, email it, chat it, or upload it as an artifact.
- If the key is lost: existing users cannot update in place. They must **uninstall first** (losing app data) and install an APK signed with a new key.
- If the key leaks: assume someone can sign fake apps as you. Replace the secrets immediately and tell users to reinstall using the new key.
- `-validity 10000` days (about 27 years) covers the life of the app.

## 5. Cut a release
1. Bump the version in `package.json` only (`versionName` = this value, `versionCode = major*10000 + minor*100 + patch`), for example:
   ```
   npm version 0.2.0 --no-git-tag-version
   ```
   (minor and patch must stay below 100, and the number must always increase: Android refuses to install over a higher versionCode.)
2. Commit and push to `main`.
3. Tag the same version and push the tag:
   ```
   git tag v0.2.0
   git push origin v0.2.0
   ```
   If the tag does not match `package.json` (`vX.Y.Z` must equal `version`) the workflow stops with an error.
4. Watch Actions → "Android APK". When it finishes there is a new GitHub Release.

**Test build without a release:** Actions → Android APK → Run workflow (workflow_dispatch). With secrets you get artifacts signed with the real key but no Release. Tick `run_smoke` to also run the emulator job.

## 6. What the workflow produces
- Every run: web tests (`npm test`), `npm run build:app`, `./gradlew testReleaseUnitTest assembleRelease`, then APK checks with `apksigner verify --print-certs` and `aapt2 dump badging` (package, minSdk 26, targetSdk 37, versionCode, not debuggable). File sizes go to the job summary.
- Artifacts: `ToneCut-<ver>-apks` (arm64-v8a, armeabi-v7a, `SHA256SUMS.txt`), `ToneCut-<ver>-x86_64-emulator` (smoke test only, never released), the R8 mapping.
- Only for a `v*` tag signed with the real key: a Release with `ToneCut-<ver>-arm64-v8a.apk`, `ToneCut-<ver>-armeabi-v7a.apk`, `SHA256SUMS.txt` and generated release notes (including the signing certificate SHA-256 for users to compare).
- Pull requests: a debug-signed APK only (file names end in `-debugkey`); secrets are never read.
- Smoke test (optional): add the `emulator-smoke` label to a PR, or tick `run_smoke` on dispatch.

## 7. Installing in Thailand and Google developer verification
As summarised in the plan (`docs/PHASE2-PLAN.md` section 1.2, researched 2026-12-16): Google began requiring app registration on **2026-09-30** in Brazil, Indonesia, Singapore and **Thailand**, and goes global in 2027. Unregistered apps can still be installed with **adb** or the **"advanced flow"** (a power-user path with security checkpoints; reports mention a waiting period). A free **limited-distribution** account (students and hobbyists) can share an app with **up to 20 devices** with no ID check, and developers who publish outside Play register in the **Android Developer Console**.

**This is research as of the plan's date. It has not been tested on a real phone and Google can change it, so check Google's current documentation before deciding.** Sources the plan cites: `android-developers.googleblog.com/2026/06/android-developer-verification.html` and `support.google.com/android-developer-console/answer/16561738`. The plan's recommendation is to start unregistered (users use the advanced flow or adb, as the README explains) and register if the app is shared widely (D5). Test this on a real phone with `docs/DEVICE-TEST.md` item 1.

Install over adb (USB cable, USB debugging on):
```
adb install -r ToneCut-0.2.0-arm64-v8a.apk
```

## 8. Troubleshooting
| Symptom | Cause / fix |
|---|---|
| Tag build fails with "signing secrets are missing" | not all four secrets are set, or a name is wrong (`gh secret list`) |
| "Keystore could not be opened" | wrong password or alias; try `keytool -list -keystore tonecut-release.jks` locally |
| "ANDROID_KEYSTORE_BASE64 is not valid base64" | copied incompletely; set it again through `gh secret set` with a pipe |
| "Tag ... does not match package.json" | make `version` equal the tag, delete the wrong tag (`git tag -d`, `git push origin :refs/tags/vX.Y.Z`) and tag again |
| Build is green but there is no Release | the build was not signed with the real key (no secrets), or the run was not from a `v*` tag |
| "App not installed" when updating | signed with a different key, or versionCode is not higher |
